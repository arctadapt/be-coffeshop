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
