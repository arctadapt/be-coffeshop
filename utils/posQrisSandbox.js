'use strict';
const {enabled,fail}=require('./posSecurity');
const {integer}=require('./cashierMoney');
const {isValidSignature}=require('./midtrans');
const origin='https://api.sandbox.midtrans.com';
const orderPattern=/^POS-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function available(env=process.env){
 return enabled(env)&&env.POS_QRIS_SANDBOX_ENABLED==='true'&&env.MIDTRANS_ENABLED==='true'&&env.MIDTRANS_ENV==='sandbox'&&typeof env.POS_QRIS_SANDBOX_SERVER_KEY==='string'&&env.POS_QRIS_SANDBOX_SERVER_KEY.startsWith('SB-Mid-server-');
}
function guard(env){if(!available(env))throw fail(503);}
function validOrder(id){if(typeof id!=='string'||!orderPattern.test(id))throw fail(422);return id;}
function amount(value){
 if(!['string','number'].includes(typeof value)||!/^\d+(?:\.0{1,2})?$/.test(String(value)))throw fail(422);
 return integer(String(value).split('.')[0],1);
}
async function call(path,{method='GET',body,env=process.env,fetcher=globalThis.fetch}={}){
 guard(env);
 try{
  const response=await fetcher(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Basic '+Buffer.from(env.POS_QRIS_SANDBOX_SERVER_KEY+':').toString('base64'),Accept:'application/json','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  if(!response.ok)throw fail(503);
  const data=await response.json();if(!data||typeof data!=='object')throw fail(503);return data;
 }catch{throw fail(503);}
}
function verifyRemote(attempt,remote){
 if(!remote||remote.order_id!==attempt.gateway_order_id||amount(remote.gross_amount)!==Number(attempt.amount)||remote.currency!=='IDR'||remote.payment_type!=='qris'||typeof remote.transaction_id!=='string'||!remote.transaction_id.trim()||remote.transaction_id.length>120)throw fail(409);
 if(attempt.gateway_transaction_id&&attempt.gateway_transaction_id!==remote.transaction_id)throw fail(409);
 if(remote.transaction_status==='settlement'&&String(remote.status_code)==='200'&&(!remote.fraud_status||remote.fraud_status==='accept'))return 'settled';
 if(remote.transaction_status==='pending')return 'pending';
 if(['expire','cancel','deny','failure'].includes(remote.transaction_status))return 'failed';
 return 'review';
}
function qrAction(remote){
 const action=Array.isArray(remote.actions)?remote.actions.find(a=>a?.name==='generate-qr-code'&&a.method==='GET'):null;
 if(!action||typeof action.url!=='string')return null;
 try{const url=new URL(action.url);if(url.origin!==origin||url.username||url.password||url.search||url.hash||!/^\/v2\/qris\/[a-zA-Z0-9_-]+\/qr-code$/.test(url.pathname)||url.pathname!=='/v2/qris/'+remote.transaction_id+'/qr-code')return null;return url.href;}catch{return null;}
}
async function charge(attempt,options={}){
 const remote=await call('/v2/charge',{...options,method:'POST',body:{payment_type:'qris',transaction_details:{order_id:validOrder(attempt.gateway_order_id),gross_amount:integer(Number(attempt.amount),1)},qris:{acquirer:'gopay'}}});
 const state=verifyRemote(attempt,remote);
 return {remote,state,qr_url:qrAction(remote)};
}
async function status(attempt,options={}){
 const remote=await call('/v2/'+encodeURIComponent(validOrder(attempt.gateway_order_id))+'/status',options);
 return {remote,state:verifyRemote(attempt,remote)};
}
function verifyNotification(payload,env=process.env){
 return available(env)&&orderPattern.test(payload?.order_id||'')&&isValidSignature(payload,{...env,MIDTRANS_SERVER_KEY:env.POS_QRIS_SANDBOX_SERVER_KEY});
}
module.exports={available,guard,charge,status,verifyRemote,verifyNotification,qrAction};
