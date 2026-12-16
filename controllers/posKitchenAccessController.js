'use strict';
const {fail}=require('../utils/posSecurity');
const {pagination}=require('../utils/cashierPagination');
module.exports=({tx,select,base,handle,id,audit,staffIsActive,findManagedUser})=>{
 async function assertKitchen(req,t){
  if(req.user.role!=='Store Staff')throw fail(403);
  await staffIsActive(req,req.user.id,t);
  const [grant]=await select("SELECT user_id FROM pos_kitchen_staff WHERE merchant_id=:merchant AND user_id=:actor AND active=true",base(req),t);
  if(!grant)throw fail(403);
 }
 const me=handle(async(req,res)=>{
  await tx(req,t=>assertKitchen(req,t));res.sendSuccess({role:'barista',permissions:['kitchen.read','kitchen.advance','kitchen.acknowledge']},'Kitchen access');
 });
 const list=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const rows=await tx(req,t=>select('SELECT k.user_id,k.active,k.updated_at,u."userName" AS username FROM pos_kitchen_staff k JOIN users u ON u.id=k.user_id WHERE k.merchant_id=:merchant ORDER BY k.active DESC,k.updated_at DESC,k.user_id LIMIT :limit OFFSET :offset',{...base(req),limit,offset},t));
  res.sendSuccess({staff:rows,page,limit},'Kitchen staff');
 });
 const change=handle(async(req,res)=>{
  const userId=id(req.params.userId),active=req.body?.active;
  if(typeof active!=='boolean')throw fail(422);
  const result=await tx(req,async t=>{
   const args={...base(req),user:userId,active};
   const [old]=await select('SELECT active FROM pos_kitchen_staff WHERE merchant_id=:merchant AND user_id=:user FOR UPDATE',args,t);
   if(active){
    const managed=await findManagedUser(req.user,userId,{merchantId:req.merchantId,transaction:t});
    if(managed.roles[0].role_name!=='Store Staff')throw fail(404);
    await staffIsActive(req,userId,t);
    const [cashier]=await select("SELECT id FROM pos_cashiers WHERE merchant_id=:merchant AND user_id=:user AND active=true",args,t);
    const [shift]=await select("SELECT id FROM pos_shifts WHERE merchant_id=:merchant AND cashier_user_id=:user AND status IN ('active','closing','needs_review')",args,t);
    if(cashier||shift)throw fail(409);
   }else if(!old)throw fail(404);
   if(old?.active===active)return {user_id:userId,active};
   const [row]=await select('INSERT INTO pos_kitchen_staff(merchant_id,user_id,active,updated_by) VALUES(:merchant,:user,:active,:actor) ON CONFLICT(merchant_id,user_id) DO UPDATE SET active=EXCLUDED.active,updated_by=EXCLUDED.updated_by,updated_at=now() RETURNING user_id,active,updated_at',args,t);
   await audit(req,active?'access.kitchen_granted':'access.kitchen_revoked',{user_id:userId},t);return row;
  });res.sendSuccess(result,'Kitchen access updated');
 });
 return {assertKitchen,me,list,change};
};
