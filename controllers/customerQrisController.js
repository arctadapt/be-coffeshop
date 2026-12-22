'use strict';
const {createHash}=require('node:crypto');
const {QueryTypes,Transaction}=require('sequelize');
const db=require('../models');
const gateway=require('../utils/customerQrisSandbox');
const {normalize}=require('../utils/tableQuotePricing');
const {priceTable}=require('./tableQuoteController');
const {denied}=require('../utils/tenantScope');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const select=(sql,replacements,transaction)=>db.sequelize.query(sql,{replacements,transaction,type:QueryTypes.SELECT,logging:false});
const fields='id,merchant_id,table_id,request_hash,gateway_order_id,gateway_transaction_id,amount,status,qr_url';
const output=r=>({id:r.id,amount:Number(r.amount),status:r.status,qr_url:r.status==='pending'?r.qr_url:null,mode:'customer_gateway_sandbox',payment_method:'qris'});
const handle=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(e){next(e);}};
async function scope(req,id,t){
 if(!UUID.test(req.params.token||'')||!UUID.test(id||''))throw denied();
 const [row]=await select('SELECT '+fields.split(',').map(f=>'o.'+f).join(',')+' FROM customer_qris_sandbox_orders o JOIN dining_tables d ON d.id=o.table_id AND d.merchant_id=o.merchant_id WHERE o.id=:id AND o.merchant_id=:merchant AND d.qr_token=:token',{id,merchant:req.publicMerchantId,token:req.params.token},t);
 return row;
}
async function record(initial,remote,state,url){
 return db.sequelize.transaction(async t=>{
  const [row]=await select('SELECT '+fields+' FROM customer_qris_sandbox_orders WHERE id=:id AND merchant_id=:merchant FOR UPDATE',{id:initial.id,merchant:initial.merchant_id},t);
  if(!row)throw denied();
  if(row.status==='settled'||row.status==='review')return row;
  if(remote&&row.gateway_transaction_id&&row.gateway_transaction_id!==remote.transaction_id)throw {status:409};
  if(row.status==='failed'&&state==='pending')return row;
  if(row.status==='failed'&&state==='settled')state='review';
  if(state==='unknown'&&row.status!=='creating')return row;
  const [updated]=await select('UPDATE customer_qris_sandbox_orders SET status=:status, gateway_transaction_id=COALESCE(gateway_transaction_id,:transaction), qr_url=:url, updated_at=now() WHERE id=:id AND merchant_id=:merchant RETURNING '+fields,{status:state,transaction:remote?.transaction_id??null,url:state==='pending'?(url||row.qr_url):null,id:row.id,merchant:row.merchant_id},t);
  return updated;
 });
}
const create=handle(async(req,res)=>{
 const merchant=req.publicMerchantId,id=req.body?.idempotency_id;
 gateway.guard(merchant);
 if(typeof id!=='string'||!UUID.test(id)||req.body?.payment_method!=='qris'||!Number.isSafeInteger(req.body?.expected_total)||req.body.expected_total<1)throw {status:422};
 const items=normalize(req.body?.lines);
 const hash=createHash('sha256').update(JSON.stringify([items,req.body.expected_total])).digest('hex');
 const reservation=await db.sequelize.transaction({isolationLevel:Transaction.ISOLATION_LEVELS.READ_COMMITTED},async t=>{
  const prior=await scope(req,id,t);
  if(prior){if(prior.request_hash!==hash)throw {status:409};return {row:prior,created:false};}
  const quote=await priceTable(req.params.token,merchant,items,t);
  if(quote.total!==req.body.expected_total||quote.total<1)throw {status:409,message:'Menu price changed; review checkout again'};
  const [row]=await select('INSERT INTO customer_qris_sandbox_orders (id,merchant_id,table_id,request_hash,gateway_order_id,amount,snapshot) VALUES(:id,:merchant,:table,:hash,:gateway,:amount,CAST(:snapshot AS jsonb)) ON CONFLICT DO NOTHING RETURNING '+fields,{id,merchant,table:quote.table_id,hash,gateway:'CUST-'+id,amount:quote.total,snapshot:JSON.stringify(quote)},t);
  if(!row){const existing=await scope(req,id,t);if(!existing||existing.request_hash!==hash)throw {status:409};return {row:existing,created:false};}
  return {row,created:true};
 });
 if(!reservation.created)return res.sendSuccess(output(reservation.row),'Existing sandbox payment');
 let charged;
 try{charged=await gateway.charge(reservation.row);}catch{
  return res.sendSuccess(output(await record(reservation.row,null,'unknown',null)),'Sandbox payment requires verification',202);
 }
 // The charge response never credits a transaction. Only a canonical status check can settle.
 const row=await record(reservation.row,charged.remote,charged.state==='pending'&&charged.qr_url?'pending':'unknown',charged.qr_url);
 return res.sendSuccess(output(row),'Customer QRIS sandbox created',201);
});
const check=handle(async(req,res)=>{
 gateway.guard(req.publicMerchantId);
 const row=await scope(req,req.params.id);
 if(!row)throw denied();
 if(row.status==='settled'||row.status==='review')return res.sendSuccess(output(row),'Sandbox payment status');
 const verified=await gateway.status(row);
 const updated=await record(row,verified.remote,verified.state,null);
 return res.sendSuccess(output(updated),'Verified sandbox payment status');
});
// Explicitly opted-in sandbox/demo aliases only; never resolve production table labels.
const demoTable=handle(async(req,res)=>{
 const merchant=req.publicMerchantId,number=req.params.number;
 gateway.guard(merchant);
 if(process.env.CUSTOMER_QRIS_SANDBOX_DEMO_LINKS!=='true'||!/^0[1-8]$/.test(number))throw denied();
 const [row]=await select('SELECT qr_token FROM dining_tables WHERE merchant_id=:merchant AND label=:label AND active=true',{merchant,label:'Meja '+number});
 if(!row)throw denied();
 return res.sendSuccess({token:row.qr_token},'Sandbox demo table');
});
module.exports={create,check,demoTable};
