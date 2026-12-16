'use strict';
const {randomUUID}=require('node:crypto');
const {fail}=require('../utils/posSecurity');
const {pagination}=require('../utils/cashierPagination');
const {METHODS}=require('../utils/posFoundation');
const fields='id,method,provider,terminal_label,active';
module.exports=({tx,select,base,handle,id,clean,audit})=>{
 const list=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const result=await tx(req,async t=>({page,limit,channels:await select('SELECT '+fields+' FROM pos_payment_channels WHERE merchant_id=:merchant ORDER BY active DESC,method,provider,terminal_label,id LIMIT :limit OFFSET :offset',{...base(req),limit,offset},t)}));
  res.sendSuccess(result,'Payment channels');
 });
 const create=handle(async(req,res)=>{
  const method=req.body?.method,provider=clean(req.body?.provider,80),label=clean(req.body?.terminal_label,80);
  if(method==='cash'||!METHODS.includes(method))throw fail(422);
  const result=await tx(req,async t=>{
   const [row]=await select('INSERT INTO pos_payment_channels(id,merchant_id,method,provider,terminal_label) VALUES(:id,:merchant,:method,:provider,:label) ON CONFLICT DO NOTHING RETURNING '+fields,{...base(req),id:randomUUID(),method,provider,label},t);
   if(!row)throw fail(409);await audit(req,'payment.channel_created',row,t);return row;
  });res.sendSuccess(result,'Payment channel created',201);
 });
 const disable=handle(async(req,res)=>{
  const channel=id(req.params.id);
  const result=await tx(req,async t=>{
   const [row]=await select('UPDATE pos_payment_channels SET active=false WHERE merchant_id=:merchant AND id=:channel RETURNING '+fields,{...base(req),channel},t);
   if(!row)throw fail(404);await audit(req,'payment.channel_disabled',row,t);return row;
  });res.sendSuccess(result,'Payment channel disabled');
 });
 // Never expose expected amounts during an open or blind-closing shift.
 const closedReport=handle(async(req,res)=>{
  const shift=id(req.params.shiftId);
  const result=await tx(req,async t=>{
   const args={...base(req),shift};
   const [row]=await select("SELECT id,status FROM pos_shifts WHERE merchant_id=:merchant AND id=:shift",args,t);
   if(!row)throw fail(404);
   if(!['closed','force_closed'].includes(row.status))throw fail(409);
   const channels=await select(`SELECT p.method,p.channel_id,p.channel_snapshot,p.mode,
    SUM(p.amount)::text AS received,SUM(COALESCE(r.amount,0))::text AS refunded,
    (SUM(p.amount)-SUM(COALESCE(r.amount,0)))::text AS net
    FROM pos_payments p LEFT JOIN LATERAL (SELECT SUM(amount) AS amount FROM pos_refunds WHERE merchant_id=p.merchant_id AND payment_id=p.id) r ON true
    WHERE p.merchant_id=:merchant AND p.shift_id=:shift GROUP BY p.method,p.channel_id,p.channel_snapshot,p.mode
    ORDER BY p.method,p.channel_id NULLS FIRST,p.mode`,args,t);
   return {shift_id:shift,channels};
  });res.sendSuccess(result,'Closed shift channel report');
 });
 return {list,create,disable,closedReport};
};