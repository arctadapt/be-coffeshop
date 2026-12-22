'use strict';
const {randomUUID}=require('node:crypto');
const {fail,verifyPin,verifyManagerPin}=require('../utils/posSecurity');
const {pinFormat}=require('../utils/posFoundation');
const {pagination}=require('../utils/cashierPagination');
const {restoreSession}=require('../utils/authSession');
module.exports=({tx,select,exec,base,handle,id,clean,audit,terminal,staffIsActive})=>{
 async function candidate(req,t){
  if(req.user.role!=='Store Staff')throw fail(403);
  const terminalId=await terminal(req,t);
  const args={...base(req),terminal:terminalId};
  const [row]=await select(`SELECT s.id,s.status,s.opened_session_id,s.cashier_id,s.business_date
   FROM pos_shifts s WHERE s.merchant_id=:merchant AND s.terminal_id=:terminal AND s.opened_by=:actor AND s.cashier_user_id=:actor
   AND s.status IN ('active','closing') AND s.opened_session_id IS NOT NULL AND s.opened_session_id<>:session FOR UPDATE`,args,t);
  return row||null;
 }
 const fields='id,shift_id,status,created_at,expires_at';
 const status=handle(async(req,res)=>{
  const result=await tx(req,async t=>{
   const row=await candidate(req,t);if(!row)return null;
   const [pending]=await select("SELECT "+fields+" FROM pos_shift_session_requests WHERE merchant_id=:merchant AND shift_id=:shift AND requested_session_id=:session AND status='pending' AND expires_at>now()",{...base(req),shift:row.id},t);
   return {shift_id:row.id,shift_status:row.status,business_date:row.business_date,request:pending||null};
  });res.sendSuccess(result,'Shift session recovery status');
 });
 const request=handle(async(req,res)=>{
  const pin=req.body?.pin;
  if(!pinFormat(pin)||req.body?.confirmed!==true)throw fail(422);
  const result=await tx(req,async t=>{
   const row=await candidate(req,t);if(!row)throw fail(404);
   const args={...base(req),shift:row.id,cashier:row.cashier_id,previous:row.opened_session_id,request:randomUUID()};
   const [cashier]=await select('SELECT pin_hash FROM pos_cashiers WHERE merchant_id=:merchant AND id=:cashier AND user_id=:actor AND active=true',args,t);
   if(!cashier||!await verifyPin(req.merchantId,pin,cashier.pin_hash))throw fail(401);
   await exec("UPDATE pos_shift_session_requests SET status='expired' WHERE merchant_id=:merchant AND shift_id=:shift AND status='pending' AND expires_at<=now()",args,t);
   const [existing]=await select("SELECT "+fields+",requested_session_id FROM pos_shift_session_requests WHERE merchant_id=:merchant AND shift_id=:shift AND status='pending' FOR UPDATE",args,t);
   if(existing){if(existing.requested_session_id!==req.sessionId)throw fail(409);const {requested_session_id,...result}=existing;return {row:result,created:false};}
   const [created]=await select("INSERT INTO pos_shift_session_requests(id,merchant_id,shift_id,cashier_user_id,previous_session_id,requested_session_id,expires_at) VALUES(:request,:merchant,:shift,:actor,:previous,:session,now()+interval '10 minutes') RETURNING "+fields,args,t);
   await audit(req,'shift.session_recovery_requested',{request_id:created.id,shift_id:row.id},t,row.id);
   return {row:created,created:true};
  });res.sendSuccess(result.row,'Shift session recovery requested',result.created?201:200);
 });
 const list=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const rows=await tx(req,t=>select(`SELECT r.id,r.shift_id,r.created_at,r.expires_at,s.status AS shift_status,t.label AS terminal_label,u."userName" AS cashier_name
   FROM pos_shift_session_requests r JOIN pos_shifts s ON s.merchant_id=r.merchant_id AND s.id=r.shift_id JOIN pos_terminals t ON t.id=s.terminal_id AND t.merchant_id=s.merchant_id JOIN users u ON u.id=r.cashier_user_id
   WHERE r.merchant_id=:merchant AND r.status='pending' AND r.expires_at>now() AND s.opened_session_id=r.previous_session_id AND s.status IN ('active','closing') AND r.cashier_user_id<>:actor
   ORDER BY r.created_at DESC,r.id LIMIT :limit OFFSET :offset`,{...base(req),limit,offset},t));
  res.sendSuccess({requests:rows,page,limit},'Session recovery requests');
 });
 const approve=handle(async(req,res)=>{
  const requestId=id(req.params.id),pin=req.body?.manager_pin,reason=clean(req.body?.reason,500);
  if(!pinFormat(pin)||req.body?.confirmed!==true)throw fail(422);
  const result=await tx(req,async t=>{
   const args={...base(req),request:requestId,reason};
   const [manager]=await select('SELECT pin_hash FROM pos_manager_pins WHERE merchant_id=:merchant AND user_id=:actor',args,t);
   if(!manager||!await verifyManagerPin(req.merchantId,req.user.id,pin,manager.pin_hash))throw fail(401);
   const [r]=await select('SELECT * FROM pos_shift_session_requests WHERE merchant_id=:merchant AND id=:request FOR UPDATE',args,t);
   if(!r)throw fail(404);
   if(r.cashier_user_id===req.user.id)throw fail(403);
   if(r.status==='approved'){if(r.approved_by!==req.user.id||r.reason!==reason)throw fail(409);return {id:r.id,shift_id:r.shift_id,status:r.status};}
   if(r.status!=='pending'||new Date(r.expires_at)<=new Date())throw fail(409);
   const scope={...args,shift:r.shift_id,cashier:r.cashier_user_id,previous:r.previous_session_id,replacement:r.requested_session_id};
   const [shift]=await select("SELECT s.id FROM pos_shifts s JOIN pos_terminals t ON t.id=s.terminal_id AND t.merchant_id=s.merchant_id WHERE s.merchant_id=:merchant AND s.id=:shift AND s.opened_by=:cashier AND s.cashier_user_id=:cashier AND s.opened_session_id=:previous AND s.status IN ('active','closing') AND t.active=true AND t.revoked_at IS NULL FOR UPDATE OF s,t",scope,t);
   if(!shift)throw fail(409);
   await staffIsActive(req,r.cashier_user_id,t);
   const [cashier]=await select("SELECT c.id FROM pos_cashiers c WHERE c.merchant_id=:merchant AND c.user_id=:cashier AND c.active=true AND NOT EXISTS(SELECT 1 FROM pos_kitchen_staff k WHERE k.merchant_id=c.merchant_id AND k.user_id=c.user_id AND k.active=true)",scope,t);
   if(!cashier)throw fail(409);
   const [session]=await select("SELECT id FROM auth_sessions WHERE id=:replacement AND user_id=:cashier AND expires_at>now() FOR SHARE",scope,t);
   if(!session)throw fail(409);
   const {scope:verified}=await restoreSession({sid:r.requested_session_id,data:{id:r.cashier_user_id}});
   if(verified.role!=='Store Staff'||!verified.merchant.some(m=>m.id===req.merchantId))throw fail(403);
   // Only the proven previous session of this cashier is revoked; never transfer the shift to another account.
   await exec('DELETE FROM auth_sessions WHERE id=:previous AND user_id=:cashier',scope,t);
   await exec('UPDATE pos_shifts SET opened_session_id=:replacement WHERE merchant_id=:merchant AND id=:shift AND opened_session_id=:previous',scope,t);
   const [saved]=await select("UPDATE pos_shift_session_requests SET status='approved',approved_by=:actor,approved_at=now(),reason=:reason WHERE merchant_id=:merchant AND id=:request RETURNING id,shift_id,status",scope,t);
   await audit(req,'shift.session_recovery_approved',{request_id:r.id,shift_id:r.shift_id,cashier_user_id:r.cashier_user_id,reason,previous_session_revoked:true},t,r.shift_id);
   return saved;
  });res.sendSuccess(result,'Shift session reassigned');
 });
 return {status,request,list,approve};
};
