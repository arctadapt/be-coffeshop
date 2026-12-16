'use strict';
const {createHash,randomUUID}=require('node:crypto');
const {fail,verifyManagerPin}=require('../utils/posSecurity');
const {rupiah,pinFormat}=require('../utils/posFoundation');
const {pagination}=require('../utils/cashierPagination');
const {quoteReturn}=require('../utils/posProductReturn');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
module.exports=({tx,select,base,handle,id,clean,audit,staffIsActive})=>{
 async function destination(req,shiftId,t){
  const [row]=await select(`SELECT s.id,s.status,s.business_date,s.opened_by,s.cashier_user_id,t.label AS terminal_label
   FROM pos_shifts s JOIN pos_terminals t ON t.id=s.terminal_id AND t.merchant_id=s.merchant_id
   WHERE s.merchant_id=:merchant AND s.id=:target AND t.active=true AND t.revoked_at IS NULL FOR UPDATE OF s,t`,{...base(req),target:shiftId},t);
  if(!row)throw fail(404);
  if(row.opened_by===req.user.id||row.cashier_user_id===req.user.id)throw fail(403);
  if(row.status!=='active')throw fail(409);
  await staffIsActive(req,row.cashier_user_id,t);
  const [fixture]=await select('SELECT id FROM pos_simulated_payment_entries WHERE merchant_id=:merchant AND shift_id=:target LIMIT 1',{...base(req),target:shiftId},t);
  if(fixture)throw fail(409);
  return row;
 }
 const targets=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const shifts=await tx(req,t=>select(`SELECT s.id,s.business_date,t.label AS terminal_label FROM pos_shifts s JOIN pos_terminals t ON t.id=s.terminal_id AND t.merchant_id=s.merchant_id
   WHERE s.merchant_id=:merchant AND s.status='active' AND t.active=true AND t.revoked_at IS NULL AND s.opened_by<>:actor AND s.cashier_user_id<>:actor
   ORDER BY s.opened_at DESC,s.id LIMIT :limit OFFSET :offset`,{...base(req),limit,offset},t));
  res.sendSuccess({shifts,page,limit},'Refund receiving shifts');
 });
 const list=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const target=req.query.refund_shift_id===undefined?null:id(req.query.refund_shift_id);
  const rows=await tx(req,async t=>{if(target)await destination(req,target,t);return select(`SELECT o.id,o.customer_name,o.order_type,o.status,o.revision,o.shift_id,o.snapshot->>'total' AS total,s.business_date,s.status AS original_shift_status,t.label AS terminal_label
   FROM pos_order_drafts o JOIN pos_shifts s ON s.id=o.shift_id AND s.merchant_id=o.merchant_id
   JOIN pos_terminals t ON t.id=s.terminal_id AND t.merchant_id=s.merchant_id
   WHERE o.merchant_id=:merchant AND o.service_shift_id=o.shift_id AND ((CAST(:target AS uuid) IS NULL AND o.status IN ('pending','paid') AND s.status='active') OR (CAST(:target AS uuid) IS NOT NULL AND o.status='paid' AND s.status IN ('closed','force_closed')))
   AND s.opened_by<>:actor AND s.cashier_user_id<>:actor
   AND EXISTS(SELECT 1 FROM pos_payments p WHERE p.merchant_id=o.merchant_id AND p.order_id=o.id)
   ORDER BY o.created_at DESC,o.id LIMIT :limit OFFSET :offset`,{...base(req),target,limit,offset},t);});
  res.sendSuccess({orders:rows,page,limit},'Refund candidates');
 });
 async function order(req,orderId,t,target=null,readOnly=false){
  const [row]=await select(`SELECT o.id,o.shift_id,o.status,o.revision,o.customer_name,o.snapshot,s.status AS shift_status,s.opened_by,s.cashier_user_id
   FROM pos_order_drafts o JOIN pos_shifts s ON s.id=o.shift_id AND s.merchant_id=o.merchant_id
   WHERE o.merchant_id=:merchant AND o.id=:order AND o.service_shift_id=o.shift_id FOR UPDATE OF o,s`,{...base(req),order:orderId},t);
  if(!row)throw fail(404);
  if(row.opened_by===req.user.id||row.cashier_user_id===req.user.id)throw fail(403);
  if(target){if(row.status!=='paid'||!['closed','force_closed'].includes(row.shift_status)||target===row.shift_id)throw fail(409);if(!readOnly)await destination(req,target,t);}else if(row.shift_status!=='active')throw fail(409);
  const [settings]=await select('SELECT operating_status FROM pos_branch_settings WHERE merchant_id=:merchant',base(req),t);
  if(!readOnly&&settings?.operating_status!=='open')throw fail(409);
  return row;
 }
 async function returnContext(req,row,t){
  const args={...base(req),order:row.id};
  const history=await select('SELECT operation_id,line_index,quantity,disposition,product_snapshot,created_at,shift_id FROM pos_product_returns WHERE merchant_id=:merchant AND order_id=:order ORDER BY created_at,operation_id,line_index',args,t);
  const tickets=await select("SELECT status,snapshot,correction_pending FROM pos_kitchen_tickets WHERE merchant_id=:merchant AND order_id=:order AND status<>'cancelled' ORDER BY order_revision,id FOR UPDATE",args,t);
  return {history,tickets};
 }
 async function summary(req,row,t){
  const args={...base(req),order:row.id,shift:row.shift_id};
  const payments=await select(`SELECT p.id,p.method,p.mode,p.amount,p.reference,p.created_at,p.shift_id AS payment_shift_id,p.channel_snapshot,
    COALESCE((SELECT SUM(r.amount) FROM pos_refunds r WHERE r.payment_id=p.id),0)::text AS refunded
    FROM pos_payments p WHERE p.merchant_id=:merchant AND p.order_id=:order ORDER BY p.created_at,p.id`,args,t);
  if(!payments.length)throw fail(409);
  const entries=payments.map(p=>({...p,amount:Number(p.amount),refunded:Number(p.refunded),refundable:Number(p.amount)-Number(p.refunded)}));
  if(entries.some(p=>p.refundable<0))throw fail(409);
  const refunds=await select(`SELECT r.id,r.payment_id,r.method,r.amount,r.reference,r.created_at,r.shift_id AS refund_shift_id,o.id AS operation_id,o.kind,o.reason,o.manager_user_id
    FROM pos_refunds r JOIN pos_refund_operations o ON o.id=r.operation_id
    WHERE r.merchant_id=:merchant AND r.order_id=:order ORDER BY r.created_at,r.id`,args,t);
  const paid=rupiah(entries.reduce((s,p)=>s+p.amount,0)),refunded=rupiah(entries.reduce((s,p)=>s+p.refunded,0));
  const {history,tickets}=await returnContext(req,row,t);
  let returnEligible=false;
  if(row.status==='paid'&&paid===Number(row.snapshot.total)){try{quoteReturn(row.snapshot,tickets,history,refunded,[]);returnEligible=true;}catch(e){if(![409,422].includes(e.status||e.statusCode))throw e;}}
  return {order:{id:row.id,shift_id:row.shift_id,status:row.status,revision:row.revision,customer_name:row.customer_name,total:Number(row.snapshot.total)},payments:entries,refunds,paid,refunded,refundable:paid-refunded,mode:'manual_qa',product_returns:history,return_eligible:returnEligible,return_products:row.snapshot.products.map((p,i)=>({...p,line_index:i,returnable_qty:p.qty-history.filter(h=>h.line_index===i).reduce((n,h)=>n+Number(h.quantity),0)})),return_taxes:row.snapshot.taxes.map(t=>({name:t.name,percentage:t.percentage}))};
 }
 const detail=handle(async(req,res)=>{
  const target=req.query.refund_shift_id===undefined?null:id(req.query.refund_shift_id);
  const operation=req.query.operation_id===undefined?null:id(req.query.operation_id);
  const result=await tx(req,async t=>{
   const orderId=id(req.params.id);
   if(target&&operation){
    const [prior]=await select('SELECT id FROM pos_refund_operations WHERE merchant_id=:merchant AND order_id=:order AND shift_id=:target AND id=:operation AND manager_user_id=:actor',{...base(req),order:orderId,target,operation},t);
    if(prior)return summary(req,await order(req,orderId,t,target,true),t);
   }
   return summary(req,await order(req,orderId,t,target),t);
  });
  res.sendSuccess(result,'Refund detail');
 });
 const record=handle(async(req,res)=>{
  const orderId=id(req.params.id),operation=id(req.body?.idempotency_id),kind=req.body?.kind,revision=req.body?.revision,pin=req.body?.manager_pin;
  const reason=clean(req.body?.reason,500);
  const target=req.body?.refund_shift_id===undefined?null:id(req.body.refund_shift_id);
  if(target&&kind!=='refund')throw fail(422);
  if(!['refund','void'].includes(kind)||!Number.isSafeInteger(revision)||revision<1||!pinFormat(pin)||req.body?.mode!=='manual_qa'||req.body?.confirmed!==true)throw fail(422);
  const raw=req.body?.entries;
  if(!Array.isArray(raw)||!raw.length||raw.length>100)throw fail(422);
  const entries=raw.map(e=>({payment_id:id(e?.payment_id),amount:rupiah(e?.amount),reference:e?.reference==null?null:clean(e.reference,120)})).sort((a,b)=>a.payment_id.localeCompare(b.payment_id));
  if(entries.some(e=>!e.amount)||new Set(entries.map(e=>e.payment_id)).size!==entries.length)throw fail(422);
  const rawReturn=req.body?.return_items;
  if(rawReturn!==undefined&&(kind!=='refund'||!Array.isArray(rawReturn)||!rawReturn.length||rawReturn.length>100))throw fail(422);
  const returnItems=rawReturn?.map(e=>{
   if(!Number.isSafeInteger(e?.line_index)||e.line_index<0||!Number.isSafeInteger(e.quantity)||e.quantity<1||!['discarded','quality_review'].includes(e.disposition))throw fail(422);
   return {line_index:e.line_index,quantity:e.quantity,disposition:e.disposition};
  }).sort((a,b)=>a.line_index-b.line_index);
  if(returnItems&&new Set(returnItems.map(e=>e.line_index)).size!==returnItems.length)throw fail(422);
  const requestHash=hash({kind,revision,reason,entries,...(target?{refund_shift_id:target}:{}),...(returnItems?{return_items:returnItems}:{})});
  const result=await tx(req,async t=>{
   const row=await order(req,orderId,t,target,!!target);
   const [manager]=await select('SELECT pin_hash FROM pos_manager_pins WHERE merchant_id=:merchant AND user_id=:actor',base(req),t);
   if(!manager||!await verifyManagerPin(req.merchantId,req.user.id,pin,manager.pin_hash))throw fail(401);
   const args={...base(req),order:orderId,shift:target||row.shift_id,operation,kind,revision,reason,requestHash};
   const [old]=await select('SELECT request_hash,manager_user_id FROM pos_refund_operations WHERE id=:operation AND merchant_id=:merchant AND order_id=:order AND shift_id=:shift',args,t);
   if(old){if(old.request_hash!==requestHash||old.manager_user_id!==req.user.id)throw fail(409);return {summary:await summary(req,row,t),created:false};}
   if(target){await destination(req,target,t);const [settings]=await select('SELECT operating_status FROM pos_branch_settings WHERE merchant_id=:merchant',base(req),t);if(settings?.operating_status!=='open')throw fail(409);}
   if(row.revision!==revision||!['pending','paid'].includes(row.status)||(kind==='refund'&&row.status!=='paid'))throw fail(409);
   const [gateway]=await select("SELECT id FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND status NOT IN ('settled','released') LIMIT 1",args,t);
   if(gateway)throw fail(409);
   const prior=await summary(req,row,t);
   if(!prior.refundable)throw fail(409);
   let returned=null;
   if(returnItems){if(!prior.return_eligible)throw fail(409);const c=await returnContext(req,row,t);returned=quoteReturn(row.snapshot,c.tickets,c.history,prior.refunded,returnItems);if(!returned.amount||returned.amount!==entries.reduce((n,e)=>n+e.amount,0))throw fail(422);}
   else if(prior.product_returns.length)throw fail(409);
   for(const e of entries){
    const payment=prior.payments.find(p=>p.id===e.payment_id);
    if(!payment||payment.mode!=='manual_qa'||e.amount>payment.refundable)throw fail(422);
    if((payment.method==='cash'&&e.reference!==null)||(payment.method!=='cash'&&(!e.reference||e.reference===payment.reference)))throw fail(422);
   }
   if(kind==='void'&&entries.reduce((s,e)=>s+e.amount,0)!==prior.refundable)throw fail(422);
   const [synthetic]=await select('SELECT id FROM pos_simulated_payment_entries WHERE merchant_id=:merchant AND shift_id=:shift LIMIT 1',args,t);
   if(synthetic)throw fail(409);
   const [inserted]=await select('INSERT INTO pos_refund_operations(id,merchant_id,order_id,shift_id,manager_user_id,kind,reason,request_hash,order_revision) VALUES(:operation,:merchant,:order,:shift,:actor,:kind,:reason,:requestHash,:revision) ON CONFLICT DO NOTHING RETURNING id',args,t);
   if(!inserted)throw fail(409);
   for(const e of entries){
    const payment=prior.payments.find(p=>p.id===e.payment_id);
    const [item]=await select('INSERT INTO pos_refunds(id,merchant_id,order_id,shift_id,operation_id,payment_id,method,amount,reference) VALUES(:id,:merchant,:order,:shift,:operation,:payment,:method,:amount,:reference) ON CONFLICT DO NOTHING RETURNING id',{...args,id:randomUUID(),payment:e.payment_id,method:payment.method,amount:e.amount,reference:e.reference},t);
    if(!item)throw fail(409);
   }
   if(returned){
    for(const item of returned.items){
     const [saved]=await select('INSERT INTO pos_product_returns(id,merchant_id,order_id,shift_id,operation_id,line_index,quantity,disposition,product_snapshot) VALUES(:id,:merchant,:order,:shift,:operation,:line,:quantity,:disposition,CAST(:product AS jsonb)) RETURNING id',{...args,id:randomUUID(),line:item.line_index,quantity:item.quantity,disposition:item.disposition,product:JSON.stringify(item.product)},t);
     if(!saved)throw fail(409);
    }
    await audit(req,'order.product_return_recorded',{order_id:orderId,operation_id:operation,amount:returned.amount,items:returned.items,inventory_restocked:false},t,args.shift);
   }
   const [updated]=await select("UPDATE pos_order_drafts SET status=:status,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND id=:order RETURNING id,shift_id,status,revision,customer_name,snapshot",{...args,status:kind==='void'?'voided':row.status},t);
   if(kind==='void'){
    const cancelled=await select("UPDATE pos_kitchen_tickets SET status='cancelled',notice='Void manager: ' || :reason,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND order_id=:order AND status IN ('new','preparing','ready') RETURNING id",args,t);
    if(cancelled.length)await audit(req,'kitchen.order_voided',{order_id:orderId,ticket_ids:cancelled.map(t=>t.id),reason},t,row.shift_id);
   }
   await audit(req,'payment.manual_qa_'+kind,{order_id:orderId,operation_id:operation,amount:entries.reduce((s,e)=>s+e.amount,0),manager_user_id:req.user.id,original_shift_id:row.shift_id,refund_shift_id:args.shift,reason},t,args.shift);
   return {summary:await summary(req,updated,t),created:true};
  });res.sendSuccess(result.summary,'Manual QA refund operation recorded',result.created?201:200);
 });
 return {targets,list,detail,record};
};
