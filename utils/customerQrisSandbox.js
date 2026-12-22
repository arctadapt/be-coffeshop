'use strict';
const {verifyRemote,qrAction}=require('./posQrisSandbox');
const origin='https://api.sandbox.midtrans.com';
const unavailable=()=>({status:503,message:'Customer QRIS sandbox unavailable'});
const orderPattern=/^CUST-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function available(merchant,env=process.env){
 const allow=(env.CUSTOMER_QRIS_SANDBOX_MERCHANT_IDS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
 return env.CUSTOMER_QRIS_SANDBOX_ENABLED==='true'&&env.MIDTRANS_ENV==='sandbox'&&typeof env.CUSTOMER_QRIS_SANDBOX_SERVER_KEY==='string'&&env.CUSTOMER_QRIS_SANDBOX_SERVER_KEY.startsWith('SB-Mid-server-')&&typeof merchant==='string'&&allow.includes(merchant.toLowerCase());
}
function guard(merchant,env){if(!available(merchant,env))throw unavailable();}
async function call(attempt,path,body,{env=process.env,fetcher=globalThis.fetch}={}){
 guard(attempt.merchant_id,env);
 if(!orderPattern.test(attempt.gateway_order_id))throw {status:422};
 try{
  const response=await fetcher(origin+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Basic '+Buffer.from(env.CUSTOMER_QRIS_SANDBOX_SERVER_KEY+':').toString('base64'),Accept:'application/json','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  if(!response.ok)throw unavailable();
  return await response.json();
 }catch{throw unavailable();}
}
async function charge(attempt,options){
 const amount=Number(attempt.amount);if(!Number.isSafeInteger(amount)||amount<1||amount>2147483647)throw {status:422};
 const remote=await call(attempt,'/v2/charge',{payment_type:'qris',transaction_details:{order_id:attempt.gateway_order_id,gross_amount:amount},qris:{acquirer:'gopay'}},options);
 return {remote,state:verifyRemote(attempt,remote),qr_url:qrAction(remote)};
}
async function status(attempt,options){
 const remote=await call(attempt,'/v2/'+encodeURIComponent(attempt.gateway_order_id)+'/status',null,options);
 return {remote,state:verifyRemote(attempt,remote)};
}
module.exports={available,guard,charge,status};
