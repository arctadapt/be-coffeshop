'use strict';
const {fail,verifyManagerPin}=require('../utils/posSecurity');
const {pinFormat}=require('../utils/posFoundation');
async function assertCashier(req,t,select,base,staffIsActive,shared=false){
 if(req.user.role==='Store Staff'){
  await staffIsActive(req,req.user.id,t);
  const [row]=await select('SELECT c.id FROM pos_cashiers c WHERE c.merchant_id=:merchant AND c.user_id=:actor AND c.active=true AND NOT EXISTS(SELECT 1 FROM pos_kitchen_staff k WHERE k.merchant_id=c.merchant_id AND k.user_id=c.user_id AND k.active=true)',base(req),t);
  if(!row)throw fail(403);
 }else if(!shared){
  const [policy]=await select('SELECT staff_cashier_required FROM pos_access_policies WHERE merchant_id=:merchant',base(req),t);
  if(policy?.staff_cashier_required)throw fail(403);
 }
}
module.exports=({tx,select,base,handle,audit,staffIsActive,terminal})=>{
 const guard=(shared=false)=>async(req,res,next)=>{
  req.posCashierRoute=shared?'shared':'operational';
  try{await tx(req,async()=>{});next();}catch(e){next(e);}
 };
 const me=handle(async(req,res)=>{
  await tx(req,t=>assertCashier(req,t,select,base,staffIsActive));res.sendSuccess({role:'cashier'},'Cashier access');
 });
 const verify=handle(async(req,res)=>{
  const row=await tx(req,async t=>{const terminalId=await terminal(req,t);const [item]=await select('SELECT id,label FROM pos_terminals WHERE merchant_id=:merchant AND id=:terminal',{...base(req),terminal:terminalId},t);return item;});
  res.sendSuccess(row,'Terminal verified');
 });
 const policy=handle(async(req,res)=>{
  const result=await tx(req,async t=>{const [row]=await select('SELECT staff_cashier_required FROM pos_access_policies WHERE merchant_id=:merchant',base(req),t);return {staff_cashier_required:row?.staff_cashier_required===true};});
  res.sendSuccess(result,'Access policy');
 });
 const change=handle(async(req,res)=>{
  const required=req.body?.staff_cashier_required,pin=req.body?.manager_pin;
  if(typeof required!=='boolean'||!pinFormat(pin)||req.body?.confirmed!==true)throw fail(422);
  const result=await tx(req,async t=>{
   const [manager]=await select('SELECT pin_hash FROM pos_manager_pins WHERE merchant_id=:merchant AND user_id=:actor',base(req),t);
   if(!manager||!await verifyManagerPin(req.merchantId,req.user.id,pin,manager.pin_hash))throw fail(401);
   const [current]=await select('SELECT staff_cashier_required FROM pos_access_policies WHERE merchant_id=:merchant',base(req),t);
   if((current?.staff_cashier_required===true)===required)return {staff_cashier_required:required};
   const [busy]=await select("SELECT id FROM pos_shifts WHERE merchant_id=:merchant AND status IN ('active','closing','needs_review') LIMIT 1",base(req),t);
   if(busy)throw fail(409);
   const [row]=await select('INSERT INTO pos_access_policies(merchant_id,staff_cashier_required,updated_by) VALUES(:merchant,:required,:actor) ON CONFLICT(merchant_id) DO UPDATE SET staff_cashier_required=EXCLUDED.staff_cashier_required,updated_by=EXCLUDED.updated_by,updated_at=now() RETURNING staff_cashier_required',{...base(req),required},t);
   await audit(req,'access.cashier_policy_changed',row,t);return row;
  });res.sendSuccess(result,'Access policy updated');
 });
 return {guard,me,verify,policy,change};
};
module.exports.assertCashier=assertCashier;
