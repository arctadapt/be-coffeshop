'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const gateway=require('../../utils/customerQrisSandbox');
const merchant='11111111-1111-4111-8111-111111111111';
const attempt={merchant_id:merchant,gateway_order_id:'CUST-22222222-2222-4222-8222-222222222222',amount:25000};
const env={CUSTOMER_QRIS_SANDBOX_ENABLED:'true',CUSTOMER_QRIS_SANDBOX_MERCHANT_IDS:merchant,CUSTOMER_QRIS_SANDBOX_SERVER_KEY:'SB-Mid-server-fixture-not-real',MIDTRANS_ENV:'sandbox'};
const remote={order_id:attempt.gateway_order_id,gross_amount:'25000.00',currency:'IDR',payment_type:'qris',transaction_id:'33333333-3333-4333-8333-333333333333',transaction_status:'pending',status_code:'201'};
test('customer payments require explicit sandbox merchant opt-in and a sandbox key',()=>{
 assert.equal(gateway.available(merchant,env),true);
 assert.equal(gateway.available(merchant,{}),false);
 assert.equal(gateway.available('other',env),false);
 assert.equal(gateway.available(merchant,{...env,MIDTRANS_ENV:'production'}),false);
 assert.equal(gateway.available(merchant,{...env,CUSTOMER_QRIS_SANDBOX_SERVER_KEY:'Mid-server-live'}),false);
});
test('charge uses only the fixed sandbox QRIS endpoint and exact server amount',async()=>{
 const url='https://api.sandbox.midtrans.com/v2/qris/'+remote.transaction_id+'/qr-code';
 const result=await gateway.charge(attempt,{env,fetcher:async(path,opts)=>{
  assert.equal(path,'https://api.sandbox.midtrans.com/v2/charge');
  assert.equal(opts.method,'POST');
  assert.deepEqual(JSON.parse(opts.body),{payment_type:'qris',transaction_details:{order_id:attempt.gateway_order_id,gross_amount:25000},qris:{acquirer:'gopay'}});
  return {ok:true,json:async()=>({...remote,actions:[{name:'generate-qr-code',method:'GET',url}]})};
 }});
 assert.equal(result.state,'pending');assert.equal(result.qr_url,url);
});
test('canonical status rejects mismatched amount, payment method or identity',async()=>{
 for(const change of [{gross_amount:'1.00'},{payment_type:'cash'},{order_id:'wrong'}]){
  await assert.rejects(gateway.status(attempt,{env,fetcher:async()=>({ok:true,json:async()=>({...remote,...change,transaction_status:'settlement',status_code:'200'})})}));
 }
 const status=await gateway.status(attempt,{env,fetcher:async(path,opts)=>{
  assert.equal(path,'https://api.sandbox.midtrans.com/v2/'+attempt.gateway_order_id+'/status');assert.equal(opts.method,'GET');
  return {ok:true,json:async()=>({...remote,transaction_status:'settlement',status_code:'200'})};
 }});
 assert.equal(status.state,'settled');
});
