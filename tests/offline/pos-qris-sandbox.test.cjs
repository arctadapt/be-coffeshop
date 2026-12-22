'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const gateway=require('../../utils/posQrisSandbox');
const attempt={gateway_order_id:'POS-11111111-1111-4111-8111-111111111111',amount:25000};
const remote={order_id:attempt.gateway_order_id,gross_amount:'25000.00',currency:'IDR',payment_type:'qris',transaction_id:'22222222-2222-4222-8222-222222222222',transaction_status:'settlement',status_code:'200',fraud_status:'accept'};
test('QRIS is unavailable by default and never enabled in production',()=>{
 assert.equal(gateway.available({}),false);
 assert.equal(gateway.available({NODE_ENV:'production',POS_QRIS_SANDBOX_ENABLED:'true'}),false);
});
test('QRIS requires consistent amount, currency, order, payment type and transaction identity',()=>{
 assert.equal(gateway.verifyRemote(attempt,remote),'settled');
 for(const patch of [{gross_amount:'24999.00'},{gross_amount:'25000.50'},{currency:'USD'},{order_id:'other'},{payment_type:'cash'}])assert.throws(()=>gateway.verifyRemote(attempt,{...remote,...patch}));
 assert.throws(()=>gateway.verifyRemote({...attempt,gateway_transaction_id:'different'},remote));
});
test('non-settlement statuses never authorize ledger credit',()=>{
 assert.equal(gateway.verifyRemote(attempt,{...remote,transaction_status:'pending'}),'pending');
 assert.equal(gateway.verifyRemote(attempt,{...remote,transaction_status:'expire'}),'failed');
 assert.equal(gateway.verifyRemote(attempt,{...remote,fraud_status:'challenge'}),'review');
 assert.equal(gateway.verifyRemote(attempt,{...remote,status_code:'201'}),'review');
 assert.equal(gateway.verifyRemote(attempt,{...remote,transaction_status:'refund'}),'review');
});
test('QR image URL is restricted to the exact sandbox transaction path',()=>{
 const path='/v2/qris/'+remote.transaction_id+'/qr-code';
 const action=url=>gateway.qrAction({...remote,actions:[{name:'generate-qr-code',method:'GET',url}]});
 assert.equal(action('https://api.sandbox.midtrans.com'+path),'https://api.sandbox.midtrans.com'+path);
 assert.equal(action('https://api.midtrans.com'+path),null);
 assert.equal(action('https://api.sandbox.midtrans.com/v2/qris/other/qr-code'),null);
 assert.equal(action('https://example.invalid'+path),null);
});

test('sandbox notification requires the matching signature and sandbox-only environment',()=>{
 const {createHash}=require('node:crypto');
 const env={NODE_ENV:'test',POS_FOUNDATION_ENABLED:'true',ALLOW_TEST_DATABASE_RESET:'yes',DB_HOST:'localhost',DB_NAME:'fixture',DB_NAME_TEST:'fixture_test',POS_PIN_PEPPER:'fixture-only-pepper-not-for-production',POS_QRIS_SANDBOX_ENABLED:'true',MIDTRANS_ENABLED:'true',MIDTRANS_ENV:'sandbox',POS_QRIS_SANDBOX_SERVER_KEY:'SB-Mid-server-fixture-not-a-real-key'};
 const payload={order_id:remote.order_id,status_code:'200',gross_amount:remote.gross_amount};
 const signature_key=createHash('sha512').update(payload.order_id+payload.status_code+payload.gross_amount+env.POS_QRIS_SANDBOX_SERVER_KEY).digest('hex');
 const signed={...payload,signature_key};
 assert.equal(gateway.verifyNotification(signed,env),true);
 assert.equal(gateway.verifyNotification({...signed,gross_amount:'1.00'},env),false);
 assert.equal(gateway.verifyNotification({...signed,status_code:'201'},env),false);
 assert.equal(gateway.verifyNotification(signed,{...env,NODE_ENV:'production'}),false);
 assert.equal(gateway.verifyNotification(signed,{...env,VERCEL:'1'}),false);
 assert.equal(gateway.verifyNotification(signed,{...env,MIDTRANS_ENV:'production'}),false);
});
