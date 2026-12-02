'use strict';
const {createHash}=require('node:crypto');
const db=require('../models');
const money=require('../utils/cashierMoney');
const {priceLines}=require('../utils/cashierOrder');
const {pagination}=require('../utils/cashierPagination');
const {fail}=require('../utils/posSecurity');
const fields='id,shift_id,cashier_user_id,customer_name,order_type,status,revision,snapshot,cancelled_reason,created_at,updated_at';
function orderBody(body,clean){
 if(!body||typeof body!=='object'||Array.isArray(body))throw fail(422);
 const customer_name=clean(body.customer_name,100);
 if(customer_name.length<2||!['dine_in','takeaway'].includes(body.order_type))throw fail(422);
 return {customer_name,order_type:body.order_type,products:money.normalizeOrder(body.products)};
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
 async function priced(body,req,t){
  const products=await priceLines(body.products,req.merchantId,t);
  const taxes=await db.tax.findAll({where:{merchant_id:req.merchantId,is_active:true,deletedAt:null},order:[['id','ASC']],transaction:t,lock:t.LOCK.UPDATE});
  return {products,...money.orderTotals(products,taxes)};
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
  const [row]=await select('SELECT '+fields+' FROM pos_order_drafts WHERE merchant_id=:merchant AND shift_id=:shift AND id=:order FOR UPDATE',{...scope(req,current),order:orderId},t);
  if(!row)throw fail(404);return row;
 }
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
   const orders=await select('SELECT '+fields+" FROM pos_order_drafts WHERE merchant_id=:merchant AND shift_id=:shift AND status='pending' ORDER BY created_at DESC,id LIMIT :limit OFFSET :offset",{...scope(req,current),limit,offset},t);
   return {page,limit,orders};
  });res.sendSuccess(result,'Pending POS orders');
 });
 const detail=handle(async(req,res)=>res.sendSuccess(await tx(req,async t=>read(req,await active(req,t),id(req.params.id),t)),'POS order detail'));
 const create=handle(async(req,res)=>{
  const order=id(req.body?.idempotency_id),body=orderBody(req.body,clean),hash=digest(body);
  const result=await tx(req,async t=>{
   const current=await active(req,t),args={...scope(req,current),order,hash};
   const [existing]=await select('SELECT '+fields+',initial_request_hash FROM pos_order_drafts WHERE id=:order AND merchant_id=:merchant AND shift_id=:shift FOR UPDATE',args,t);
   if(existing){if(existing.initial_request_hash!==hash)throw fail(409);delete existing.initial_request_hash;return {row:existing,created:false};}
   const snapshot=await priced(body,req,t);
   assertQuote(req,current,body,snapshot);
   const [row]=await select('INSERT INTO pos_order_drafts(id,merchant_id,shift_id,cashier_user_id,customer_name,order_type,initial_request_hash,snapshot) VALUES(:order,:merchant,:shift,:cashier,:customer,:type,:hash,CAST(:snapshot AS jsonb)) ON CONFLICT DO NOTHING RETURNING '+fields,{...args,customer:body.customer_name,type:body.order_type,snapshot:JSON.stringify(snapshot)},t);
   if(!row)throw fail(409);
   await audit(req,'order.draft_created',{order_id:row.id,revision:row.revision,cashier_user_id:current.cashier_user_id},t,current.id);
   return {row,created:true};
  });res.sendSuccess(result.row,'POS draft saved',result.created?201:200);
 });
 const update=handle(async(req,res)=>{
  const order=id(req.params.id),body=orderBody(req.body,clean),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t),old=await read(req,current,order,t);
   if(old.status!=='pending'||old.revision!==revision)throw fail(409);
   const snapshot=await priced(body,req,t);
   assertQuote(req,current,body,snapshot);
   const [row]=await select('UPDATE pos_order_drafts SET customer_name=:customer,order_type=:type,snapshot=CAST(:snapshot AS jsonb),revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND shift_id=:shift AND id=:order RETURNING '+fields,{...scope(req,current),order,customer:body.customer_name,type:body.order_type,snapshot:JSON.stringify(snapshot)},t);
   await audit(req,'order.draft_updated',{order_id:row.id,revision:row.revision,cashier_user_id:current.cashier_user_id},t,current.id);
   return row;
  });res.sendSuccess(result,'POS draft updated');
 });
 const cancel=handle(async(req,res)=>{
  const order=id(req.params.id),reason=clean(req.body?.reason,500),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t),old=await read(req,current,order,t);
   if(old.status!=='pending'||old.revision!==revision)throw fail(409);
   const [row]=await select("UPDATE pos_order_drafts SET status='cancelled',cancelled_reason=:reason,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND shift_id=:shift AND id=:order RETURNING "+fields,{...scope(req,current),order,reason},t);
   await audit(req,'order.draft_cancelled',{order_id:row.id,revision:row.revision,reason,cashier_user_id:current.cashier_user_id},t,current.id);
   return row;
  });res.sendSuccess(result,'POS draft cancelled');
 });
 return {catalog,list,detail,quote,create,update,cancel};
};
