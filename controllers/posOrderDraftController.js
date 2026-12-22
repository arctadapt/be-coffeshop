'use strict';
const {enqueuePaidDocuments}=require('../utils/posPrintDocuments');
const kitchen=require('../utils/posKitchen');
const {createHash}=require('node:crypto');
const db=require('../models');
const money=require('../utils/cashierMoney');
const {priceLines}=require('../utils/cashierOrder');
const {pagination}=require('../utils/cashierPagination');
const {fail}=require('../utils/posSecurity');
const {normalizeTableSelection,resolveSelectedTable}=require('../utils/posTableSelection');
const {METHODS,rupiah}=require('../utils/posFoundation');
const fields='id,shift_id,service_shift_id,cashier_user_id,customer_name,order_type,status,revision,snapshot,cancelled_reason,paid_at,created_at,updated_at';
function orderBody(body,clean){
 if(!body||typeof body!=='object'||Array.isArray(body))throw fail(422);
 const customer_name=clean(body.customer_name,100);
 if(customer_name.length<2||!['dine_in','takeaway'].includes(body.order_type))throw fail(422);
 return {customer_name,order_type:body.order_type,...normalizeTableSelection(body),products:money.normalizeOrder(body.products)};
}
const digest=body=>createHash('sha256').update(JSON.stringify(body)).digest('hex');
module.exports=({tx,terminal,shift,select,base,handle,id,clean,audit})=>{
 async function active(req,t){
  const current=await shift(req,t,await terminal(req,t));
  if(current.status!=='active')throw fail(409);
  const [settings]=await select('SELECT operating_status FROM pos_branch_settings WHERE merchant_id=:merchant',base(req),t);
  if(settings?.operating_status!=='open')throw fail(409);
  return current;
 }
 const scope=(req,current)=>({...base(req),shift:current.id,cashier:current.cashier_user_id});
 const paymentFields='id,order_id,shift_id,cashier_user_id,method,mode,amount,tendered,change_amount,reference,order_revision,created_at,channel_id,channel_snapshot';
 async function paymentRows(req,order,t){
  return select('SELECT '+paymentFields+' FROM pos_payments WHERE merchant_id=:merchant AND order_id=:order ORDER BY created_at,id',{...base(req),order},t);
 }
 async function paymentSummary(row,payments,req,t){
  const total=rupiah(Number(row.snapshot.total)),paid=rupiah(payments.reduce((sum,p)=>sum+Number(p.amount),0));
  const [entry]=await select('SELECT COALESCE(SUM(amount),0)::text AS total FROM pos_refunds WHERE merchant_id=:merchant AND order_id=:order',{...base(req),order:row.id},t);
  const refunded=rupiah(Number(entry.total)),adjustment=rupiah(row.snapshot.item_void_refund_total??0);if(refunded>paid||adjustment>refunded||paid-adjustment>total||(row.status==='paid'&&paid-adjustment!==total))throw fail(409);
  const [gateway]=await select("SELECT id,status FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND status NOT IN ('settled','released') ORDER BY created_at DESC,id LIMIT 1",{...base(req),order:row.id},t);
  return {order:{...row,gateway_unresolved:!!gateway},payments,total,paid,refunded,net_paid:paid-refunded,remaining:row.status==='voided'?0:total-paid+adjustment,mode:'manual_qa',gateway_unresolved:!!gateway,gateway_attempt:gateway||null};
 }
 async function assertNoUnresolvedGateway(req,order,t){
  const [pending]=await select("SELECT id FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND status NOT IN ('settled','released') LIMIT 1",{...base(req),order},t);
  if(pending)throw fail(409);
 }
 async function assertUnpaid(req,order,t){
  await assertNoUnresolvedGateway(req,order,t);
  if((await paymentRows(req,order,t)).length)throw fail(409);
 }
 const paymentDetail=handle(async(req,res)=>{
  const order=id(req.params.id);
  const result=await tx(req,async t=>{
   const current=await active(req,t),row=await read(req,current,order,t);
   return paymentSummary(row,await paymentRows(req,order,t),req,t);
  });res.sendSuccess(result,'POS payment summary');
 });
 const recordPayment=handle(async(req,res)=>{
  const order=id(req.params.id),paymentId=id(req.body?.idempotency_id),method=req.body?.method,revision=req.body?.revision;
  const tendered=rupiah(req.body?.tendered);
  if(!METHODS.includes(method)||!tendered||!Number.isSafeInteger(revision)||revision<1||req.body?.confirmed!==true||req.body?.mode!=='manual_qa')throw fail(422);
  const channel=req.body?.channel_id==null?null:id(req.body.channel_id);
  if(method==='cash'&&channel)throw fail(422);
  const reference=method==='cash'?null:clean(req.body?.reference,120);
  if(method==='cash'&&req.body?.reference!=null)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t),row=await read(req,current,order,t),payments=await paymentRows(req,order,t);
   const old=payments.find(p=>p.id===paymentId);
   if(old){
    if(old.shift_id!==current.id||old.method!==method||Number(old.tendered)!==tendered||old.reference!==reference||old.order_revision!==revision||(old.channel_id||null)!==channel)throw fail(409);
    return {summary:await paymentSummary(row,payments,req,t),created:false};
   }
   if(row.status!=='pending'||row.revision!==revision)throw fail(409);
   await assertNoUnresolvedGateway(req,order,t);
   const {remaining}=await paymentSummary(row,payments,req,t);
   if(remaining<=0||(method!=='cash'&&tendered>remaining))throw fail(422);
   const amount=Math.min(tendered,remaining),change=tendered-amount;
   let channelSnapshot=null;
   if(channel){const [chosen]=await select('SELECT id,method,provider,terminal_label FROM pos_payment_channels WHERE merchant_id=:merchant AND id=:channel AND active=true',{...base(req),channel},t);if(!chosen||chosen.method!==method)throw fail(422);channelSnapshot=chosen;}
   else if(method!=='cash'){const [configured]=await select('SELECT id FROM pos_payment_channels WHERE merchant_id=:merchant AND method=:method AND active=true LIMIT 1',{...base(req),method},t);if(configured)throw fail(422);}
   // Synthetic receipt fixtures must never be mixed with attributed QA payment records.
   const [fixture]=await select('SELECT id FROM pos_simulated_payment_entries WHERE merchant_id=:merchant AND shift_id=:shift LIMIT 1',scope(req,current),t);
   if(fixture)throw fail(409);
   const [entry]=await select('INSERT INTO pos_payments(id,merchant_id,order_id,shift_id,cashier_user_id,method,amount,tendered,change_amount,reference,order_revision,channel_id,channel_snapshot) VALUES(:payment,:merchant,:order,:shift,:cashier,:method,:amount,:tendered,:change,:reference,:revision,:channel,CAST(:channelSnapshot AS jsonb)) ON CONFLICT DO NOTHING RETURNING '+paymentFields,{...scope(req,current),payment:paymentId,order,method,amount,tendered,change,reference,revision,channel,channelSnapshot:channelSnapshot?JSON.stringify(channelSnapshot):null},t);
   if(!entry)throw fail(409);
   const [updated]=await select("UPDATE pos_order_drafts SET status=CASE WHEN :remaining = 0 THEN 'paid' ELSE 'pending' END,paid_at=CASE WHEN :remaining = 0 THEN now() ELSE NULL END,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND service_shift_id=:shift AND id=:order RETURNING "+fields,{...scope(req,current),order,remaining:remaining-amount},t);
   if(updated.status==='paid')await enqueuePaidDocuments(select,{...scope(req,current),order},t);
   await audit(req,'payment.manual_qa_recorded',{order_id:order,payment_id:entry.id,method,amount,channel_id:channel,change_amount:change,cashier_user_id:current.cashier_user_id},t,current.id);
   return {summary:await paymentSummary(updated,[...payments,entry],req,t),created:true};
  });res.sendSuccess(result.summary,'Manual QA payment recorded',result.created?201:200);
 });
 async function priced(body,req,t){
  const table=await resolveSelectedTable(body,req.merchantId,select,t);
  const products=await priceLines(body.products,req.merchantId,t);
  const taxes=await db.tax.findAll({where:{merchant_id:req.merchantId,is_active:true,deletedAt:null},order:[['id','ASC']],transaction:t,lock:t.LOCK.UPDATE});
  return {products,...money.orderTotals(products,taxes),...(table?{table}:{})};
 }
 function quoteHash(req,current,body,snapshot){
  return digest({merchant_id:req.merchantId,shift_id:current.id,body,snapshot});
 }
 function assertQuote(req,current,body,snapshot){
  if(typeof req.body?.quote_hash!=='string'||req.body.quote_hash!==quoteHash(req,current,body,snapshot))throw fail(409);
 }
 const quote=handle(async(req,res)=>{
  const body=orderBody(req.body,clean);
  const result=await tx(req,async t=>{
   const current=await active(req,t),snapshot=await priced(body,req,t);
   return {snapshot,quote_hash:quoteHash(req,current,body,snapshot)};
  });res.sendSuccess(result,'Review POS order quote');
 });
 async function read(req,current,orderId,t){
  const [row]=await select('SELECT '+fields+' FROM pos_order_drafts WHERE merchant_id=:merchant AND service_shift_id=:shift AND id=:order FOR UPDATE',{...scope(req,current),order:orderId},t);
  if(!row)throw fail(404);return row;
 }
 // Merchant transaction lock serializes bill creation, edits and table availability.
 async function assertTableFree(req,body,order,t){
  if(!body.table_id)return;
  const [occupied]=await select("SELECT id FROM pos_order_drafts WHERE merchant_id=:merchant AND status='pending' AND snapshot->'table'->>'id'=:table AND id<>:order LIMIT 1",{...base(req),table:body.table_id,order},t);
  if(occupied)throw fail(409);
 }
 // Physical occupancy is independent of the payment ledger.
 async function markOccupied(req,table,t){
  if(!table)return;
  const [row]=await select('UPDATE dining_tables SET occupied_at=COALESCE(occupied_at,now()),occupancy_revision=occupancy_revision+1,updated_at=now() WHERE merchant_id=:merchant AND id=:table AND active=true RETURNING id',{...base(req),table:table.id},t);
  if(!row)throw fail(409);
 }
 const releaseTable=handle(async(req,res)=>{
  const table=id(req.params.id),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<0)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t);
   const [row]=await select('SELECT id,label,occupied_at,occupancy_revision FROM dining_tables WHERE merchant_id=:merchant AND id=:table AND active=true FOR UPDATE',{...base(req),table},t);
   if(!row)throw fail(404);
   if(row.occupancy_revision!==revision)throw fail(409);
   const [bill]=await select("SELECT id FROM pos_order_drafts WHERE merchant_id=:merchant AND status='pending' AND snapshot->'table'->>'id'=:table LIMIT 1",{...base(req),table},t);
   if(bill)throw fail(409);
   if(!row.occupied_at)return {id:row.id,label:row.label,occupied:false,open_bill:false,occupancy_revision:revision};
   const [updated]=await select('UPDATE dining_tables SET occupied_at=NULL,occupancy_revision=occupancy_revision+1,updated_at=now() WHERE merchant_id=:merchant AND id=:table RETURNING id,label,occupancy_revision',{...base(req),table},t);
   await audit(req,'table.released',{table_id:table,previous_revision:revision,occupancy_revision:updated.occupancy_revision,cashier_user_id:current.cashier_user_id},t,current.id);
   return {...updated,occupied:false,open_bill:false};
  });res.sendSuccess(result,'Table released');
 });
 const tables=handle(async(req,res)=>{
  const result=await tx(req,async t=>{
   await active(req,t);
   const {page,limit,offset}=pagination(req.query);
   const rows=await select('SELECT d.id,d.label,d.qr_token,(d.occupied_at IS NOT NULL) AS occupied,d.occupancy_revision,EXISTS(SELECT 1 FROM pos_order_drafts o WHERE o.merchant_id=d.merchant_id AND o.status=\'pending\' AND o.snapshot->\'table\'->>\'id\'=d.id::text) AS open_bill FROM dining_tables d WHERE d.merchant_id=:merchant AND d.active=true ORDER BY d.label,d.id LIMIT :limit OFFSET :offset',{...base(req),limit,offset},t);
   return {page,limit,tables:rows};
  });res.sendSuccess(result,'Active POS dining tables');
 });
 const catalog=handle(async(req,res)=>{
  const result=await tx(req,async t=>{
   await active(req,t);
   const {page,limit,offset}=pagination(req.query);
   const products=await db.product.findAll({attributes:['id','name','price','desc','image_path','category_id'],where:{deletedAt:null},include:[
    {association:'category',required:true,attributes:['id','name'],where:{merchant_id:req.merchantId,deletedAt:null}},
    {association:'addons',required:false,attributes:['id','name','type','price'],where:{deletedAt:null}}
   ],order:[['name','ASC'],['id','ASC']],limit,offset,transaction:t});
   return {page,limit,products};
  });res.sendSuccess(result,'POS catalog');
 });
 const list=handle(async(req,res)=>{
  const result=await tx(req,async t=>{
   const current=await active(req,t);const {page,limit,offset}=pagination(req.query);
   const orders=await select('SELECT '+fields+",COALESCE((SELECT SUM(p.amount) FROM pos_payments p WHERE p.merchant_id=pos_order_drafts.merchant_id AND p.order_id=pos_order_drafts.id),0)::text AS payment_received FROM pos_order_drafts WHERE merchant_id=:merchant AND service_shift_id=:shift AND status='pending' ORDER BY created_at DESC,id LIMIT :limit OFFSET :offset",{...scope(req,current),limit,offset},t);
   return {page,limit,orders:orders.map(o=>({...o,payment_received:Number(o.payment_received)}))};
  });res.sendSuccess(result,'Pending POS orders');
 });
 const detail=handle(async(req,res)=>res.sendSuccess(await tx(req,async t=>{const row=await read(req,await active(req,t),id(req.params.id),t);const summary=await paymentSummary(row,await paymentRows(req,row.id,t),req,t);return {...summary.order,payment_received:summary.paid,kitchen_confirmed:await kitchen.confirmed(select,{...base(req),order:row.id},t)};}),'POS order detail'));
 const create=handle(async(req,res)=>{
  const order=id(req.body?.idempotency_id),body=orderBody(req.body,clean),hash=digest(body);
  const result=await tx(req,async t=>{
   const current=await active(req,t),args={...scope(req,current),order,hash};
   const [existing]=await select('SELECT '+fields+',initial_request_hash FROM pos_order_drafts WHERE id=:order AND merchant_id=:merchant AND service_shift_id=:shift FOR UPDATE',args,t);
   if(existing){if(existing.initial_request_hash!==hash)throw fail(409);delete existing.initial_request_hash;const summary=await paymentSummary(existing,await paymentRows(req,existing.id,t),req,t);return {row:{...summary.order,payment_received:summary.paid},created:false};}
   const snapshot=await priced(body,req,t);
   assertQuote(req,current,body,snapshot);
   await assertTableFree(req,body,order,t);
   const [row]=await select('INSERT INTO pos_order_drafts(id,merchant_id,shift_id,service_shift_id,cashier_user_id,customer_name,order_type,initial_request_hash,snapshot) VALUES(:order,:merchant,:shift,:shift,:cashier,:customer,:type,:hash,CAST(:snapshot AS jsonb)) ON CONFLICT DO NOTHING RETURNING '+fields,{...args,customer:body.customer_name,type:body.order_type,snapshot:JSON.stringify(snapshot)},t);
   if(!row)throw fail(409);
   await markOccupied(req,snapshot.table,t);
   await audit(req,'order.draft_created',{order_id:row.id,revision:row.revision,cashier_user_id:current.cashier_user_id},t,current.id);
   return {row,created:true};
  });res.sendSuccess(result.row,'POS draft saved',result.created?201:200);
 });
 const update=handle(async(req,res)=>{
  const order=id(req.params.id),body=orderBody(req.body,clean),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t),old=await read(req,current,order,t);
   if(old.status!=='pending'||old.revision!==revision||old.snapshot.merge_history?.length||old.snapshot.table_history?.length)throw fail(409);
   await assertUnpaid(req,order,t);
   if(await kitchen.confirmed(select,{...base(req),order},t))throw fail(409);
   const snapshot=await priced(body,req,t);
   assertQuote(req,current,body,snapshot);
   await assertTableFree(req,body,order,t);
   const [row]=await select('UPDATE pos_order_drafts SET customer_name=:customer,order_type=:type,snapshot=CAST(:snapshot AS jsonb),revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND service_shift_id=:shift AND id=:order RETURNING '+fields,{...scope(req,current),order,customer:body.customer_name,type:body.order_type,snapshot:JSON.stringify(snapshot)},t);
   await markOccupied(req,snapshot.table,t);
   await audit(req,'order.draft_updated',{order_id:row.id,revision:row.revision,cashier_user_id:current.cashier_user_id},t,current.id);
   return row;
  });res.sendSuccess(result,'POS draft updated');
 });
 // Append-only amendment: old lines and their prices remain immutable.
 // The reviewed quote is bound to the order, its revision and the current shift.
 async function appendContext(req,t){
  const order=id(req.params.id),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(422);
  const items=money.normalizeOrder(req.body?.products);
  const current=await active(req,t),old=await read(req,current,order,t);
  if(old.status!=='pending'||old.revision!==revision)throw fail(409);
  await assertNoUnresolvedGateway(req,order,t);
  const payments=await paymentRows(req,order,t),summary=await paymentSummary(old,payments,req,t);
  if(summary.refunded!==0)throw fail(409);
  if(!Array.isArray(old.snapshot.products)||!Array.isArray(old.snapshot.taxes)||old.snapshot.products.length+items.length>100)throw fail(422);
  // New products use current catalog prices; existing lines and the original tax rates are frozen.
  const added=await priceLines(items,req.merchantId,t);
  const products=[...old.snapshot.products,...added];
  const snapshot={...old.snapshot,products,...money.orderTotals(products,old.snapshot.taxes)};
  if(snapshot.total<old.snapshot.total||snapshot.total<=summary.paid)throw fail(409);
  const quote_hash=digest({merchant_id:req.merchantId,shift_id:current.id,order,revision,items,snapshot});
  return {current,old,snapshot,quote_hash,paid:summary.paid,added};
 }
 const appendQuote=handle(async(req,res)=>{
  const result=await tx(req,async t=>{const a=await appendContext(req,t);return {snapshot:a.snapshot,quote_hash:a.quote_hash,payment_received:a.paid,remaining:a.snapshot.total-a.paid};});
  res.sendSuccess(result,'Review additional items');
 });
 const append=handle(async(req,res)=>{
  const result=await tx(req,async t=>{
   const a=await appendContext(req,t);
   if(typeof req.body?.quote_hash!=='string'||req.body.quote_hash!==a.quote_hash)throw fail(409);
   const [row]=await select('UPDATE pos_order_drafts SET snapshot=CAST(:snapshot AS jsonb),revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND service_shift_id=:shift AND id=:order AND revision=:revision AND status=\'pending\' RETURNING '+fields,{...scope(req,a.current),order:a.old.id,revision:a.old.revision,snapshot:JSON.stringify(a.snapshot)},t);
   if(!row)throw fail(409);
   const kitchen_confirmed=await kitchen.confirmed(select,{...base(req),order:a.old.id},t);
   if(kitchen_confirmed)await kitchen.enqueue(select,{...base(req),order:a.old.id},row,a.added,'addition',t);
   await audit(req,'order.items_appended',{order_id:row.id,revision:row.revision,previous_total:a.old.snapshot.total,total:a.snapshot.total,added:a.added,payment_received:a.paid},t,a.current.id);
   return {...row,payment_received:a.paid,kitchen_confirmed};
  });res.sendSuccess(result,'Additional items saved');
 });
 // All table operations run under the same merchant transaction lock.
 async function tableTarget(req,table,t){
  const [row]=await select('SELECT id,label,occupied_at,occupancy_revision FROM dining_tables WHERE merchant_id=:merchant AND id=:table AND active=true FOR UPDATE',{...base(req),table},t);
  if(!row)throw fail(404);return row;
 }
 async function transferable(req,current,order,revision,t){
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(422);
  const row=await read(req,current,order,t);
  if(row.status!=='pending'||row.revision!==revision||row.order_type!=='dine_in'||!row.snapshot.table?.id)throw fail(409);
  await assertNoUnresolvedGateway(req,order,t);
  const summary=await paymentSummary(row,await paymentRows(req,order,t),req,t);
  if(summary.refunded||summary.remaining<=0)throw fail(409);
  return {row,paid:summary.paid};
 }
 const moveTable=handle(async(req,res)=>{
  const order=id(req.params.id),destination=id(req.body?.table_id),revision=req.body?.revision,tableRevision=req.body?.table_revision;
  if(!Number.isSafeInteger(tableRevision)||tableRevision<0)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t),a=await transferable(req,current,order,revision,t);
   const from=a.row.snapshot.table,to=await tableTarget(req,destination,t);
   if(from.id===to.id||to.occupied_at||to.occupancy_revision!==tableRevision)throw fail(409);
   await assertTableFree(req,{table_id:to.id},order,t);
   const table={id:to.id,label:to.label};
   const snapshot={...a.row.snapshot,table,table_history:[...(a.row.snapshot.table_history||[]),{from,to:table,revision:revision+1}]};
   const [row]=await select('UPDATE pos_order_drafts SET snapshot=CAST(:snapshot AS jsonb),revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND service_shift_id=:shift AND id=:order RETURNING '+fields,{...scope(req,current),order,snapshot:JSON.stringify(snapshot)},t);
   await markOccupied(req,table,t);await markOccupied(req,from,t);
   const kitchen_confirmed=await kitchen.confirmed(select,{...base(req),order},t);
   if(kitchen_confirmed)await kitchen.relocate(select,base(req),order,order,table,'Pindah dari '+from.label,t);
   await audit(req,'order.table_moved',{order_id:order,from,to:table,revision:row.revision,payment_received:a.paid},t,current.id);
   return {...row,payment_received:a.paid,kitchen_confirmed};
  });res.sendSuccess(result,'Table moved');
 });
 const mergeTable=handle(async(req,res)=>{
  const source=id(req.params.id),target=id(req.body?.target_order_id),revision=req.body?.revision,targetRevision=req.body?.target_revision;
  if(source===target)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t);
   const a=await transferable(req,current,source,revision,t),b=await transferable(req,current,target,targetRevision,t);
   if(a.row.snapshot.table.id===b.row.snapshot.table.id||(a.paid>0&&b.paid>0))throw fail(409);
   // Keep the ID with payments so no ledger rows or gateway references need rewriting.
   const confirmedA=await kitchen.confirmed(select,{...base(req),order:source},t),confirmedB=await kitchen.confirmed(select,{...base(req),order:target},t);
   if(confirmedA!==confirmedB)throw fail(409);
   const survivor=a.paid>0?a:b,absorbed=survivor===a?b:a;
   const table=b.row.snapshot.table,from=a.row.snapshot.table;
   await tableTarget(req,table.id,t);await tableTarget(req,from.id,t);
   const x=survivor.row.snapshot,y=absorbed.row.snapshot;
   const taxKey=s=>JSON.stringify((s.taxes||[]).map(v=>[v.id,v.name,v.desc,v.percentage]));
   if(!Array.isArray(x.taxes)||!Array.isArray(y.taxes)||taxKey(x)!==taxKey(y)||x.products.length+y.products.length>100)throw fail(409);
   const products=[...x.products,...y.products],totals=money.orderTotals(products,x.taxes);
   // Do not silently change the combined amount due because of tax rounding.
   if(totals.total!==Number(x.total)+Number(y.total))throw fail(409);
   const history={source_order_id:source,target_order_id:target,absorbed_order_id:absorbed.row.id,retained_order_id:survivor.row.id,source_table:from,target_table:table,absorbed_line_start:x.products.length,absorbed_line_count:y.products.length,source_revision:revision,target_revision:targetRevision};
   const snapshot={...x,...totals,products,table,merge_history:[...(x.merge_history||[]),...(y.merge_history||[]),history]};
   // Retain the absorbed snapshot and explicitly mark its successor.
   const archived={...y,merged_into:survivor.row.id};
   await select("UPDATE pos_order_drafts SET status='cancelled',cancelled_reason=:reason,snapshot=CAST(:snapshot AS jsonb),revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND service_shift_id=:shift AND id=:order RETURNING id",{...scope(req,current),order:absorbed.row.id,reason:'Merged into '+survivor.row.id,snapshot:JSON.stringify(archived)},t);
   const [row]=await select('UPDATE pos_order_drafts SET snapshot=CAST(:snapshot AS jsonb),revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND service_shift_id=:shift AND id=:order RETURNING '+fields,{...scope(req,current),order:survivor.row.id,snapshot:JSON.stringify(snapshot)},t);
   await markOccupied(req,table,t);await markOccupied(req,from,t);
   if(confirmedA){await kitchen.relocate(select,base(req),survivor.row.id,survivor.row.id,table,'Tagihan digabung',t);await kitchen.relocate(select,base(req),absorbed.row.id,survivor.row.id,table,'Digabung dari '+from.label,t);}
   await audit(req,'order.tables_merged',{...history,total:totals.total,payment_received:survivor.paid,revision:row.revision},t,current.id);
   return {order:{...row,payment_received:survivor.paid,kitchen_confirmed:confirmedA},absorbed_order_id:absorbed.row.id};
  });res.sendSuccess(result,'Table bills merged');
 });
 const cancel=handle(async(req,res)=>{
  const order=id(req.params.id),reason=clean(req.body?.reason,500),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t),old=await read(req,current,order,t);
   if(old.status!=='pending'||old.revision!==revision)throw fail(409);
   await assertUnpaid(req,order,t);
   if(await kitchen.confirmed(select,{...base(req),order},t))throw fail(409);
   const [row]=await select("UPDATE pos_order_drafts SET status='cancelled',cancelled_reason=:reason,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND service_shift_id=:shift AND id=:order RETURNING "+fields,{...scope(req,current),order,reason},t);
   await audit(req,'order.draft_cancelled',{order_id:row.id,revision:row.revision,reason,cashier_user_id:current.cashier_user_id},t,current.id);
   return row;
  });res.sendSuccess(result,'POS draft cancelled');
 });
 return {tables,releaseTable,catalog,list,detail,quote,create,update,appendQuote,append,moveTable,mergeTable,cancel,paymentDetail,recordPayment};
};
