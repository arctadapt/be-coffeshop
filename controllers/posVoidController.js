'use strict';
const {randomUUID,createHash}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {fail,verifyManagerPin}=require('../utils/posSecurity');
const {pinFormat,rupiah}=require('../utils/posFoundation');
const {pagination}=require('../utils/cashierPagination');
const {orderTotals}=require('../utils/cashierMoney');
const {enqueuePaidDocuments}=require('../utils/posPrintDocuments');
const {splitLine}=require('../utils/posVoidQuantity');
const projection=p=>({name:p.name,qty:p.qty,addons:p.addons.map(a=>({name:a.name,qty:a.qty}))});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
module.exports=({tx,select,base,handle,id,clean,audit})=>{
 async function read(req,order,t){
  const [row]=await select(`SELECT o.id,o.shift_id,o.status,o.revision,o.snapshot,o.customer_name,o.order_type,s.status AS shift_status,s.opened_by,s.cashier_user_id
    FROM pos_order_drafts o JOIN pos_shifts s ON s.merchant_id=o.merchant_id AND s.id=o.service_shift_id
    WHERE o.merchant_id=:merchant AND o.id=:order AND o.shift_id=o.service_shift_id FOR UPDATE OF o,s`,{...base(req),order},t);
  if(!row)throw fail(404);
  if(row.opened_by===req.user.id||row.cashier_user_id===req.user.id)throw fail(403);
  if(row.shift_status!=='active')throw fail(409);
  const [settings]=await select('SELECT operating_status FROM pos_branch_settings WHERE merchant_id=:merchant',base(req),t);
  if(settings?.operating_status!=='open')throw fail(409);
  return row;
 }
 async function context(req,row,t){
  const args={...base(req),order:row.id,shift:row.shift_id};
  const [paid]=await select('SELECT COALESCE(SUM(amount),0)::text AS total FROM pos_payments WHERE merchant_id=:merchant AND order_id=:order',args,t);
  const [refund]=await select('SELECT id FROM pos_refunds WHERE merchant_id=:merchant AND order_id=:order LIMIT 1',args,t);
  const [gateway]=await select("SELECT id FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND status NOT IN ('settled','released') LIMIT 1",args,t);
  const tickets=await select("SELECT id,origin_order_id,order_revision,snapshot,status,revision,notice,correction_pending FROM pos_kitchen_tickets WHERE merchant_id=:merchant AND order_id=:order AND status<>'cancelled' ORDER BY order_revision,id FOR UPDATE",args,t);
  const allLines=tickets.flatMap(ticket=>ticket.snapshot.products.map((product,index)=>({ticket,index,product})));
  const mapped=!tickets.length||(!row.snapshot.merge_history?.length&&tickets.every(x=>x.origin_order_id===row.id)&&isDeepStrictEqual(allLines.map(x=>x.product),row.snapshot.products.map(projection)));
  const [unack]=await select('SELECT id FROM pos_kitchen_tickets WHERE merchant_id=:merchant AND order_id=:order AND correction_pending=true LIMIT 1',args,t);
  const history=await select('SELECT id,kind,order_revision,reason,result,created_at FROM pos_order_voids WHERE merchant_id=:merchant AND order_id=:order ORDER BY created_at,id',args,t);
  return {args,paid:rupiah(Number(paid.total)),blocked:!!unack||!!refund||!!gateway||!!row.snapshot.merge_history?.length||!mapped,tickets,allLines,history};
 }
 const list=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const orders=await tx(req,t=>select(`SELECT o.id,o.customer_name,o.order_type,o.status,o.revision,o.shift_id,o.snapshot->>'total' AS total,o.snapshot->'table' AS table_info
   FROM pos_order_drafts o JOIN pos_shifts s ON s.merchant_id=o.merchant_id AND s.id=o.service_shift_id
   WHERE o.merchant_id=:merchant AND o.status='pending' AND o.shift_id=o.service_shift_id AND s.status='active'
   AND s.opened_by<>:actor AND s.cashier_user_id<>:actor ORDER BY o.created_at DESC,o.id LIMIT :limit OFFSET :offset`,{...base(req),limit,offset},t));
  res.sendSuccess({orders,page,limit},'Void candidates');
 });
 const detail=handle(async(req,res)=>{
  const result=await tx(req,async t=>{
   const row=await read(req,id(req.params.id),t),c=await context(req,row,t);
   const [noncash]=await select("SELECT id FROM pos_payments WHERE merchant_id=:merchant AND order_id=:order AND (method<>'cash' OR mode<>'manual_qa' OR shift_id<>:shift) LIMIT 1",c.args,t);
   const payments=await select('SELECT id,method,mode,amount::text AS amount,reference,channel_snapshot FROM pos_payments WHERE merchant_id=:merchant AND order_id=:order AND shift_id=:shift ORDER BY created_at,id',c.args,t);
   return {refund_payments:payments.map(p=>({...p,amount:Number(p.amount)})),cash_refund_eligible:!noncash&&!c.blocked,taxes:row.snapshot.taxes.map(tax=>({name:tax.name,percentage:tax.percentage})),order:{id:row.id,revision:row.revision,status:row.status,customer_name:row.customer_name,total:Number(row.snapshot.total),table:row.snapshot.table||null,products:row.snapshot.products.map((p,i)=>({...p,line_index:i,kitchen_status:c.tickets.length?c.allLines[i]?.ticket.status||'unknown':null}))},paid:c.paid,blocked:c.blocked,history:c.history};
  });res.sendSuccess(result,'Void detail');
 });
 const record=handle(async(req,res)=>{
  const order=id(req.params.id),operation=id(req.body?.idempotency_id),kind=req.body?.kind,revision=req.body?.revision,line=req.body?.line_index,qty=req.body?.quantity,refundCash=req.body?.refund_cash,pin=req.body?.manager_pin,reason=clean(req.body?.reason,500);
  if(!['line','cancel'].includes(kind)||!Number.isSafeInteger(revision)||revision<1||!pinFormat(pin)||req.body?.confirmed!==true||(kind==='line'&&(!Number.isSafeInteger(line)||line<0))||(kind==='cancel'&&(line!==undefined||qty!==undefined))||(qty!==undefined&&(!Number.isSafeInteger(qty)||qty<1))||(refundCash!==undefined&&(!Number.isSafeInteger(refundCash)||refundCash<0)))throw fail(422);
  const acknowledge=req.body?.kitchen_correction;
  if(acknowledge!==undefined&&typeof acknowledge!=='boolean')throw fail(422);
  const raw=req.body?.refund_entries;
  if(raw!==undefined&&(!Array.isArray(raw)||!raw.length||raw.length>100||refundCash!==undefined))throw fail(422);
  const entries=raw?.map(e=>({payment_id:id(e?.payment_id),amount:rupiah(e?.amount),reference:e?.reference==null?null:clean(e.reference,120)})).sort((a,b)=>a.payment_id.localeCompare(b.payment_id));
  if(entries&&(entries.some(e=>!e.amount)||new Set(entries.map(e=>e.payment_id)).size!==entries.length))throw fail(422);
  const requestHash=hash({kind,revision,line,quantity:qty,refund_cash:refundCash,refund_entries:entries,kitchen_correction:acknowledge,reason});
  const result=await tx(req,async t=>{
   const row=await read(req,order,t);
   const [manager]=await select('SELECT pin_hash FROM pos_manager_pins WHERE merchant_id=:merchant AND user_id=:actor',base(req),t);
   if(!manager||!await verifyManagerPin(req.merchantId,req.user.id,pin,manager.pin_hash))throw fail(401);
   const args={...base(req),order,operation,shift:row.shift_id,reason,revision,kind};
   const [old]=await select('SELECT request_hash,manager_user_id,result FROM pos_order_voids WHERE merchant_id=:merchant AND order_id=:order AND id=:operation',args,t);
   if(old){if(old.request_hash!==requestHash||old.manager_user_id!==req.user.id)throw fail(409);return {created:false,result:old.result};}
   if(row.status!=='pending'||row.revision!==revision)throw fail(409);
   const c=await context(req,row,t);
   if(c.blocked)throw fail(409);
   const products=row.snapshot.products;
   if(!Array.isArray(products)||!products.length||(kind==='line'&&line>=products.length))throw fail(422);
   const split=kind==='line'?splitLine(products[line],qty??products[line].qty):null;
   const removed=kind==='cancel'?products:[split.removed];
   const nextProducts=kind==='cancel'?[]:products.flatMap((p,i)=>i!==line?[p]:split.remaining?[split.remaining]:[]);
   if(kind==='line'&&!nextProducts.length)throw fail(422);
   const totals=orderTotals(nextProducts,row.snapshot.taxes);
   const excess=Math.max(0,c.paid-totals.total);
   if((kind==='cancel'&&c.paid!==0)||(kind==='line'&&!totals.total))throw fail(409);
   if((entries?entries.reduce((n,e)=>n+e.amount,0):refundCash??0)!==excess)throw fail(422);
   if(excess){
    const payments=await select("SELECT id,method,mode,amount,reference FROM pos_payments WHERE merchant_id=:merchant AND order_id=:order AND shift_id=:shift ORDER BY created_at,id FOR UPDATE",args,t);
    if(payments.reduce((n,p)=>n+Number(p.amount),0)!==c.paid)throw fail(409);
    if(!entries&&payments.some(p=>p.method!=='cash'||p.mode!=='manual_qa'))throw fail(409);
    if(entries)for(const e of entries){const p=payments.find(p=>p.id===e.payment_id);if(!p||p.mode!=='manual_qa'||e.amount>Number(p.amount)||(p.method==='cash'?e.reference!==null:!e.reference||e.reference===p.reference))throw fail(422);}
    const [operationRow]=await select("INSERT INTO pos_refund_operations(id,merchant_id,order_id,shift_id,manager_user_id,kind,reason,request_hash,order_revision) VALUES(:operation,:merchant,:order,:shift,:actor,'refund',:reason,:hash,:revision) ON CONFLICT DO NOTHING RETURNING id",{...args,hash:requestHash},t);if(!operationRow)throw fail(409);
    let remaining=excess;
    const allocations=entries||payments.flatMap(p=>{const amount=Math.min(remaining,Number(p.amount));remaining-=amount;return amount?[{payment_id:p.id,amount,reference:null}]:[];});
    for(const entry of allocations){const payment=payments.find(p=>p.id===entry.payment_id);const [saved]=await select("INSERT INTO pos_refunds(id,merchant_id,order_id,shift_id,operation_id,payment_id,method,amount,reference) VALUES(:id,:merchant,:order,:shift,:operation,:payment,:method,:amount,:reference) ON CONFLICT DO NOTHING RETURNING id",{...args,id:randomUUID(),payment:payment.id,method:payment.method,amount:entry.amount,reference:entry.reference},t);if(!saved)throw fail(409);}
   }
   const selected=kind==='cancel'?c.tickets:c.tickets.length?[c.allLines[line].ticket]:[];
   if(selected.some(ticket=>!['new','preparing','ready'].includes(ticket.status)||ticket.correction_pending))throw fail(409);
   if(selected.some(ticket=>ticket.status!=='new')&&acknowledge!==true)throw fail(409);
   const kitchenChanges=[];
   for(const ticket of selected){
    const next=kind==='cancel'?[]:ticket.snapshot.products.flatMap((p,i)=>i!==c.allLines[line].index?[p]:split.remaining?[projection(split.remaining)]:[]);
    const status=next.length?ticket.status:'cancelled';
    const needsAck=ticket.status!=='new';
    // Preserve original cancelled ticket content; partial reductions are recorded in the immutable void operation.
    const snapshot=next.length?{...ticket.snapshot,products:next}:ticket.snapshot;
    const [updated]=await select("UPDATE pos_kitchen_tickets SET snapshot=CAST(:snapshot AS jsonb),status=:status,notice=:notice,correction_pending=:needsAck,correction_note=:correctionNote,correction_ack_at=NULL,correction_ack_by=NULL,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND id=:ticket AND revision=:ticketRevision RETURNING id,revision,status",{...args,ticket:ticket.id,ticketRevision:ticket.revision,snapshot:JSON.stringify(snapshot),status,needsAck,correctionNote:needsAck?'Koreksi manager: '+removed.map(p=>p.qty+' × '+p.name).join(', ').slice(0,240):null,notice:'Void manager: '+removed.map(p=>p.qty+' × '+p.name).join(', ').slice(0,240)},t);
    if(!updated)throw fail(409);
    kitchenChanges.push({ticket_id:ticket.id,before:ticket.snapshot,after:snapshot,status,revision:updated.revision,requires_ack:needsAck});
   }
   const newStatus=kind==='cancel'?'cancelled':totals.total===c.paid-excess?'paid':'pending';
   const snapshot=kind==='cancel'?row.snapshot:{...row.snapshot,...totals,products:nextProducts,...(excess?{item_void_refund_total:excess}:{})};
   const [updated]=await select("UPDATE pos_order_drafts SET status=:status,snapshot=CAST(:snapshot AS jsonb),cancelled_reason=:cancelReason,paid_at=CASE WHEN :status = 'paid' THEN now() ELSE NULL END,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND id=:order AND revision=:revision RETURNING id,status,revision",{...args,status:newStatus,snapshot:JSON.stringify(snapshot),cancelReason:kind==='cancel'?reason:null},t);
   if(!updated)throw fail(409);
   if(newStatus==='paid')await enqueuePaidDocuments(select,args,t);
   const result={operation_id:operation,order_id:row.id,status:newStatus,revision:updated.revision,previous_total:Number(row.snapshot.total),total:totals.total,paid:c.paid,refund_amount:excess,net_paid:c.paid-excess,remaining:totals.total-c.paid+excess,removed,kitchen_changes:kitchenChanges.map(({ticket_id,status,revision,requires_ack})=>({ticket_id,status,revision,requires_ack}))};
   const [saved]=await select("INSERT INTO pos_order_voids(id,merchant_id,order_id,shift_id,manager_user_id,kind,order_revision,reason,request_hash,before_snapshot,after_snapshot,kitchen_changes,result) VALUES(:operation,:merchant,:order,:shift,:actor,:kind,:revision,:reason,:hash,CAST(:before AS jsonb),CAST(:after AS jsonb),CAST(:changes AS jsonb),CAST(:result AS jsonb)) ON CONFLICT DO NOTHING RETURNING id",{...args,hash:requestHash,before:JSON.stringify(row.snapshot),after:JSON.stringify(snapshot),changes:JSON.stringify(kitchenChanges),result:JSON.stringify(result)},t);
   if(!saved)throw fail(409);
   await audit(req,'order.manager_'+(kind==='cancel'?'cancelled':'line_voided'),{operation_id:operation,order_id:order,revision:updated.revision,reason,removed,previous_total:result.previous_total,total:result.total,refund_amount:excess,kitchen_changes:result.kitchen_changes},t,row.shift_id);
   return {created:true,result};
  });res.sendSuccess(result.result,'Manager void recorded',result.created?201:200);
 });
 return {list,detail,record};
};
