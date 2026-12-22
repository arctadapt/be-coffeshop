'use strict';
const {enqueuePaidDocuments}=require('../utils/posPrintDocuments');
const {randomUUID}=require('node:crypto');
const {sequelize}=require('../models');
const gateway=require('../utils/posQrisSandbox');
const {fail,verifyManagerPin}=require('../utils/posSecurity');
const {pinFormat}=require('../utils/posFoundation');
const {pagination}=require('../utils/cashierPagination');
const {assertRelease,releasedDecision}=require('../utils/posQrisReconciliation');
const {rupiah}=require('../utils/posFoundation');
const fields='id,merchant_id,order_id,shift_id,cashier_user_id,actor_id,order_revision,amount,gateway_order_id,gateway_transaction_id,status,qr_url,payment_id,created_at,updated_at,released_at,released_by,release_reason,release_remote_status,last_verified_at,last_remote_status,review_reason';
const publicFields=a=>({late_settlement_eligible:a.status==='review'&&a.review_reason==='late_settlement_after_failure'&&!a.released_at&&!a.payment_id,id:a.id,order_id:a.order_id,amount:Number(a.amount),status:a.status,qr_url:a.status==='pending'?a.qr_url:null,payment_id:a.payment_id,released_at:a.released_at,last_verified_at:a.last_verified_at,last_remote_status:a.last_remote_status,review_reason:a.review_reason,mode:'gateway_sandbox'});
module.exports=({tx,terminal,shift,select,exec,base,handle,id,clean,audit})=>{
 async function scope(req,t,orderId){
  const current=await shift(req,t,await terminal(req,t));
  if(current.status!=='active')throw fail(409);
  const [order]=await select('SELECT id,status,revision,snapshot FROM pos_order_drafts WHERE merchant_id=:merchant AND service_shift_id=:shift AND id=:order FOR UPDATE',{...base(req),shift:current.id,order:orderId},t);
  if(!order)throw fail(404);
  return {current,order};
 }
 async function find(req,t,orderId,attemptId){
  const {current}=await scope(req,t,orderId);
  const [row]=await select('SELECT '+fields+' FROM pos_qris_attempts WHERE merchant_id=:merchant AND shift_id=:shift AND order_id=:order AND id=:attempt',{...base(req),shift:current.id,order:orderId,attempt:attemptId},t);
  if(!row)throw fail(404);return row;
 }
 async function lockAttempt(initial,fn){
  return sequelize.transaction(async t=>{
   const [merchant]=await select('SELECT id FROM merchants WHERE id=:merchant AND "deletedAt" IS NULL FOR UPDATE',{merchant:initial.merchant_id},t);
   if(!merchant)throw fail(404);
   const [row]=await select('SELECT '+fields+' FROM pos_qris_attempts WHERE id=:id AND merchant_id=:merchant FOR UPDATE',{id:initial.id,merchant:initial.merchant_id},t);
   if(!row)throw fail(404);return fn(row,t);
  });
 }
 async function update(row,t,status,transactionId,qrUrl){
  const [item]=await select('UPDATE pos_qris_attempts SET status=:status,gateway_transaction_id=COALESCE(gateway_transaction_id,:transactionId),qr_url=:qrUrl,updated_at=now() WHERE id=:id RETURNING '+fields,{id:row.id,status,transactionId:transactionId??null,qrUrl:qrUrl??null},t);
  return item;
 }
 // Only a validated canonical status response reaches this function.
 // Do not persist the raw provider payload or credentials.
 async function observe(before,after,remote,reason,t){
  const allowed=['settlement','pending','expire','cancel','deny','failure','capture','refund','partial_refund','authorize','chargeback','partial_chargeback'];
  const remoteStatus=allowed.includes(remote.transaction_status)?remote.transaction_status:'other';
  const reviewReason=after.status==='review'?(before.review_reason||reason||'unexpected_status'):null;
  const [recorded]=await select('UPDATE pos_qris_attempts SET last_verified_at=now(),last_remote_status=:remote,review_reason=:reason WHERE id=:id AND merchant_id=:merchant RETURNING '+fields,{id:after.id,merchant:after.merchant_id,remote:remoteStatus,reason:reviewReason},t);
  if(before.status!==after.status||before.last_remote_status!==remoteStatus||before.review_reason!==reviewReason){
   await exec("INSERT INTO pos_audit_events(id,merchant_id,actor_id,shift_id,event_type,details) VALUES(:id,:merchant,:actor,:shift,'payment.gateway_status_verified',CAST(:details AS jsonb))",{id:randomUUID(),merchant:after.merchant_id,actor:after.actor_id,shift:after.shift_id,details:JSON.stringify({attempt_id:after.id,order_id:after.order_id,from:before.status,to:after.status,remote_status:remoteStatus,review_reason:reviewReason,source:'canonical_gateway_status',amount:Number(after.amount)})},t);
  }
  return recorded;
 }
 async function settle(row,remote,t,observed,strict=false){
   const reject=reason=>{if(strict)throw fail(409);return observed(update(row,t,'review',remote.transaction_id,null),reason);};
   const args={merchant:row.merchant_id,order:row.order_id,shift:row.shift_id};
   const [order]=await select('SELECT id,status,revision,snapshot FROM pos_order_drafts WHERE merchant_id=:merchant AND id=:order AND service_shift_id=:shift FOR UPDATE',args,t);
   const [current]=await select('SELECT status,cashier_user_id FROM pos_shifts WHERE merchant_id=:merchant AND id=:shift FOR UPDATE',args,t);
   const [sum]=await select('SELECT COALESCE(SUM(amount),0)::text AS total FROM pos_payments WHERE merchant_id=:merchant AND order_id=:order',args,t);
   const [synthetic]=await select('SELECT id FROM pos_simulated_payment_entries WHERE merchant_id=:merchant AND shift_id=:shift LIMIT 1',args,t);
   if(!order||!current||current.status!=='active'||current.cashier_user_id!==row.cashier_user_id||order.status!=='pending'||order.revision!==row.order_revision||Number(order.snapshot.total)-Number(sum.total)!==Number(row.amount)||synthetic)return reject('order_or_shift_changed');
   if(strict){
    const [refund]=await select('SELECT id FROM pos_refunds WHERE merchant_id=:merchant AND order_id=:order LIMIT 1',args,t);
    const [other]=await select("SELECT id FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND id<>:attempt AND status NOT IN ('settled','released') LIMIT 1",{...args,attempt:row.id},t);
    if(refund||other||row.released_at||row.payment_id)throw fail(409);
   }
   const [entry]=await select("INSERT INTO pos_payments(id,merchant_id,order_id,shift_id,cashier_user_id,method,mode,amount,tendered,change_amount,reference,order_revision) VALUES(:payment,:merchant,:order,:shift,:cashier,'qris','gateway_sandbox',:amount,:amount,0,:reference,:revision) ON CONFLICT DO NOTHING RETURNING id",{...args,payment:randomUUID(),cashier:row.cashier_user_id,amount:Number(row.amount),reference:row.gateway_order_id,revision:row.order_revision},t);
   if(!entry)return reject('ledger_conflict');
   await exec("UPDATE pos_order_drafts SET status='paid',paid_at=now(),revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND id=:order",args,t);
   const [settled]=await select("UPDATE pos_qris_attempts SET status='settled',review_reason=NULL,gateway_transaction_id=:transactionId,payment_id=:payment,qr_url=NULL,updated_at=now() WHERE id=:id RETURNING "+fields,{id:row.id,transactionId:remote.transaction_id,payment:entry.id},t);
   await enqueuePaidDocuments(select,args,t);
   await exec("INSERT INTO pos_audit_events(id,merchant_id,actor_id,shift_id,event_type,details) VALUES(:id,:merchant,:actor,:shift,'payment.gateway_sandbox_settled',CAST(:details AS jsonb))",{...args,id:randomUUID(),actor:row.actor_id,details:JSON.stringify({order_id:row.order_id,payment_id:entry.id,attempt_id:row.id,source:'verified_gateway_status',amount:Number(row.amount)})},t);
   return observed(settled,null);
 }
 async function apply(initial,verified){
  return lockAttempt(initial,async(row,t)=>{
   const {remote,state}=verified;
   const latest=gateway.verifyRemote(row,remote);
   if(latest!==state)throw fail(409);
   const observed=async(after,reason)=>observe(row,await after,remote,reason,t);
   const released=releasedDecision(row,state);
   if(released)return observed(released===row.status?row:update(row,t,released,remote.transaction_id,null),state==='settled'?'late_settlement_after_release':'contradiction_after_release');
   if(row.status==='settled')return observed(['review','failed'].includes(state)?update(row,t,'review',remote.transaction_id,null):row,'contradiction_after_settlement');
   if(row.status==='review')return observed(row,row.review_reason);
   if(state!=='settled'){
    // An old pending status must not overwrite terminal failure.
    if(row.status==='failed'&&state==='pending')return observed(row,null);
    return observed(update(row,t,state,remote.transaction_id,state==='pending'?row.qr_url:null),'unexpected_gateway_status');
   }
   if(row.status==='failed')return observed(update(row,t,'review',remote.transaction_id,null),'late_settlement_after_failure');
   return settle(row,remote,t,observed);
  });
 }
 const create=handle(async(req,res)=>{
  gateway.guard();
  const orderId=id(req.params.id),attempt=id(req.body?.idempotency_id),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(422);
  const reserved=await tx(req,async t=>{
   const {current,order}=await scope(req,t,orderId);
   const args={...base(req),shift:current.id,order:orderId,attempt};
   const [old]=await select('SELECT '+fields+' FROM pos_qris_attempts WHERE id=:attempt AND merchant_id=:merchant AND order_id=:order AND shift_id=:shift',args,t);
   if(old){if(old.order_revision!==revision)throw fail(409);return {row:old,created:false};}
   if(order.status!=='pending'||order.revision!==revision)throw fail(409);
   const [blocked]=await select("SELECT id FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND status NOT IN ('settled','released') LIMIT 1",args,t);
   if(blocked)throw fail(409);
   const [settings]=await select('SELECT operating_status FROM pos_branch_settings WHERE merchant_id=:merchant',args,t);
   if(settings?.operating_status!=='open')throw fail(409);
   const [sum]=await select('SELECT COALESCE(SUM(amount),0)::text AS total FROM pos_payments WHERE merchant_id=:merchant AND order_id=:order',args,t);
   const amount=rupiah(Number(order.snapshot.total)-Number(sum.total));
   if(!amount)throw fail(409);
   const [synthetic]=await select('SELECT id FROM pos_simulated_payment_entries WHERE merchant_id=:merchant AND shift_id=:shift LIMIT 1',args,t);
   if(synthetic)throw fail(409);
   const [row]=await select('INSERT INTO pos_qris_attempts(id,merchant_id,order_id,shift_id,cashier_user_id,actor_id,order_revision,amount,gateway_order_id) VALUES(:attempt,:merchant,:order,:shift,:cashier,:actor,:revision,:amount,:gateway) ON CONFLICT DO NOTHING RETURNING '+fields,{...args,cashier:current.cashier_user_id,revision,amount,gateway:'POS-'+attempt},t);
   if(!row)throw fail(409);
   await audit(req,'payment.gateway_sandbox_reserved',{order_id:orderId,attempt_id:row.id,amount},t,current.id);
   return {row,created:true};
  });
  if(!reserved.created)return res.sendSuccess(publicFields(reserved.row),'Existing QRIS reservation');
  let charged;
  try{charged=await gateway.charge(reserved.row);}catch{
   const row=await lockAttempt(reserved.row,(r,t)=>r.status==='creating'?update(r,t,'unknown',null,null):r);
   return res.sendSuccess(publicFields(row),'QRIS status requires reconciliation',202);
  }
  // A charge response can display a QR, but never credit funds. Only GET Status can settle.
  const row=await lockAttempt(reserved.row,(r,t)=>{
   if(r.status!=='creating')return r;
   gateway.verifyRemote(r,charged.remote);
   return update(r,t,charged.state==='pending'&&charged.qr_url?'pending':'unknown',charged.remote.transaction_id,charged.qr_url);
  });
  res.sendSuccess(publicFields(row),'QRIS sandbox reserved',201);
 });
 const list=handle(async(req,res)=>{
  gateway.guard();
  const result=await tx(req,async t=>{
   const orderId=id(req.params.id),{current}=await scope(req,t,orderId);
   const rows=await select('SELECT '+fields+' FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND shift_id=:shift ORDER BY created_at DESC,id LIMIT 20',{...base(req),order:orderId,shift:current.id},t);
   return rows.map(publicFields);
  });res.sendSuccess(result,'QRIS sandbox attempts');
 });
 const reconcile=handle(async(req,res)=>{
  gateway.guard();
  const row=await tx(req,t=>find(req,t,id(req.params.id),id(req.params.attemptId)));
  const verified=await gateway.status(row);
  res.sendSuccess(publicFields(await apply(row,verified)),'Verified QRIS sandbox status');
 });
 const webhook=handle(async(req,res)=>{
  gateway.guard();
  if(!gateway.verifyNotification(req.body))throw fail(403);
  const [row]=await select('SELECT '+fields+' FROM pos_qris_attempts WHERE gateway_order_id=:gateway',{gateway:req.body.order_id});
  if(!row)throw fail(404);
  // Signed notifications are hints only; fetch canonical status independently.
  const verified=await gateway.status(row);
  await apply(row,verified);
  res.sendSuccess({received:true},'Notification processed');
 });
 async function managerAttempt(req,t,attemptId){
  const [row]=await select('SELECT '+fields+' FROM pos_qris_attempts WHERE merchant_id=:merchant AND id=:attempt FOR UPDATE',{...base(req),attempt:attemptId},t);
  if(!row)throw fail(404);
  const [current]=await select('SELECT id,status,opened_by,cashier_user_id FROM pos_shifts WHERE merchant_id=:merchant AND id=:shift FOR UPDATE',{...base(req),shift:row.shift_id},t);
  if(!current)throw fail(404);
  if(current.opened_by===req.user.id||current.cashier_user_id===req.user.id)throw fail(403);
  return {row,current};
 }
 const managerList=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const rows=await tx(req,t=>select(`SELECT a.id,a.order_id,a.shift_id,a.status,a.amount,a.created_at,a.released_at,a.last_verified_at,a.last_remote_status,a.review_reason,s.status AS shift_status,o.customer_name
    FROM pos_qris_attempts a JOIN pos_shifts s ON s.merchant_id=a.merchant_id AND s.id=a.shift_id
    JOIN pos_order_drafts o ON o.merchant_id=a.merchant_id AND o.id=a.order_id
    WHERE a.merchant_id=:merchant AND a.status NOT IN ('settled','released') AND s.opened_by<>:actor AND s.cashier_user_id<>:actor
    ORDER BY a.created_at DESC,a.id LIMIT :limit OFFSET :offset`,{...base(req),limit,offset},t));
  res.sendSuccess({attempts:rows,page,limit},'Gateway reconciliation candidates');
 });
 const managerCheck=handle(async(req,res)=>{
  gateway.guard();
  const {row}=await tx(req,t=>managerAttempt(req,t,id(req.params.attemptId)));
  const verified=await gateway.status(row);
  res.sendSuccess(publicFields(await apply(row,verified)),'Verified gateway status');
 });
 const managerRelease=handle(async(req,res)=>{
  gateway.guard();
  const attemptId=id(req.params.attemptId),pin=req.body?.manager_pin,reason=clean(req.body?.reason,500);
  if(!pinFormat(pin)||req.body?.confirmed!==true)throw fail(422);
  const initial=await tx(req,async t=>{
   const {row}=await managerAttempt(req,t,attemptId);
   const [manager]=await select('SELECT pin_hash FROM pos_manager_pins WHERE merchant_id=:merchant AND user_id=:actor',base(req),t);
   if(!manager||!await verifyManagerPin(req.merchantId,req.user.id,pin,manager.pin_hash))throw fail(401);
   if(row.status==='released'&&row.released_by===req.user.id&&row.release_reason===reason)return {row,replay:true};
   if(row.status!=='failed'||row.released_at||row.payment_id)throw fail(409);
   return {row,replay:false};
  });
  if(initial.replay)return res.sendSuccess(publicFields(initial.row),'Existing approved release');
  const verified=await gateway.status(initial.row);
  const result=await tx(req,async t=>{
   const {row,current}=await managerAttempt(req,t,attemptId);
   if(row.status==='released'&&row.released_by===req.user.id&&row.release_reason===reason)return row;
   const [manager]=await select('SELECT pin_hash FROM pos_manager_pins WHERE merchant_id=:merchant AND user_id=:actor',base(req),t);
   if(!manager||!await verifyManagerPin(req.merchantId,req.user.id,pin,manager.pin_hash))throw fail(401);
   if(gateway.verifyRemote(row,verified.remote)!==verified.state)throw fail(409);
   const [order]=await select('SELECT status FROM pos_order_drafts WHERE merchant_id=:merchant AND id=:order AND service_shift_id=:shift FOR UPDATE',{...base(req),order:row.order_id,shift:row.shift_id},t);
   assertRelease(row,verified,current,order);
   const [updated]=await select("UPDATE pos_qris_attempts SET status='released',released_at=now(),released_by=:actor,release_reason=:reason,release_remote_status=:remote,qr_url=NULL,updated_at=now() WHERE merchant_id=:merchant AND id=:attempt RETURNING "+fields,{...base(req),attempt:row.id,reason,remote:verified.remote.transaction_status},t);
   await audit(req,'payment.gateway_sandbox_released',{attempt_id:row.id,order_id:row.order_id,reason,remote_status:verified.remote.transaction_status},t,row.shift_id);
   return observe(row,updated,verified.remote,null,t);
  });
  res.sendSuccess(publicFields(result),'Gateway failure released after manager approval');
 });
 // A manager may accept only a previously uncredited, unreleased late settlement.
 // Contradictory or released payments require independent refund/reconciliation evidence.
 const managerAcceptLate=handle(async(req,res)=>{
  gateway.guard();
  const attemptId=id(req.params.attemptId),pin=req.body?.manager_pin,reason=clean(req.body?.reason,500);
  if(!pinFormat(pin)||req.body?.confirmed!==true)throw fail(422);
  async function authorized(t){
   const context=await managerAttempt(req,t,attemptId);
   const [manager]=await select('SELECT pin_hash FROM pos_manager_pins WHERE merchant_id=:merchant AND user_id=:actor',base(req),t);
   if(!manager||!await verifyManagerPin(req.merchantId,req.user.id,pin,manager.pin_hash))throw fail(401);
   return context;
  }
  async function prior(t){
   const [record]=await select('SELECT manager_user_id,reason,payment_id FROM pos_gateway_resolutions WHERE merchant_id=:merchant AND attempt_id=:attempt',{...base(req),attempt:attemptId},t);
   return record;
  }
  function eligible(row,current){
   if(row.status!=='review'||row.review_reason!=='late_settlement_after_failure'||row.released_at||row.payment_id||current.status!=='active'||row.last_remote_status!=='settlement')throw fail(409);
  }
  const initial=await tx(req,async t=>{
   const {row,current}=await authorized(t);
   const record=await prior(t);
   if(record){if(record.manager_user_id!==req.user.id||record.reason!==reason||row.status!=='settled'||row.payment_id!==record.payment_id)throw fail(409);return {row,replay:true};}
   eligible(row,current);return {row,replay:false};
  });
  if(initial.replay)return res.sendSuccess(publicFields(initial.row),'Existing approved settlement');
  const verified=await gateway.status(initial.row);
  const result=await tx(req,async t=>{
   const {row,current}=await authorized(t);
   const record=await prior(t);
   if(record){if(record.manager_user_id!==req.user.id||record.reason!==reason||row.status!=='settled'||row.payment_id!==record.payment_id)throw fail(409);return row;}
   eligible(row,current);
   if(String(row.last_verified_at)!==String(initial.row.last_verified_at)||verified.state!=='settled'||gateway.verifyRemote(row,verified.remote)!=='settled')throw fail(409);
   const settled=await settle(row,verified.remote,t,async(after,note)=>observe(row,await after,verified.remote,note,t),true);
   const [saved]=await select("INSERT INTO pos_gateway_resolutions(id,merchant_id,attempt_id,payment_id,manager_user_id,reason,decision) VALUES(:id,:merchant,:attempt,:payment,:actor,:reason,'accept_late_settlement') ON CONFLICT DO NOTHING RETURNING id",{...base(req),id:randomUUID(),attempt:row.id,payment:settled.payment_id,reason},t);
   if(!saved)throw fail(409);
   await audit(req,'payment.gateway_late_settlement_accepted',{attempt_id:row.id,order_id:row.order_id,payment_id:settled.payment_id,resolution_id:saved.id,reason,amount:Number(row.amount)},t,row.shift_id);
   return settled;
  });
  res.sendSuccess(publicFields(result),'Approved verified late settlement');
 });
 return {create,list,reconcile,webhook,managerList,managerCheck,managerRelease,managerAcceptLate};
};
