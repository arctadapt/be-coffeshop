'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {canRelease,assertRelease,releasedDecision}=require('../../utils/posQrisReconciliation');
const row={status:'failed',gateway_transaction_id:'fixture-transaction',payment_id:null,released_at:null};
const verified={state:'failed',remote:{transaction_status:'expire',transaction_id:'fixture-transaction'}};
const shift={status:'active'},order={status:'pending'};
test('only independently verified terminal failure on active original shift is releasable',()=>{
 assert.equal(canRelease(row,verified,shift,order),true);
 for(const patch of [{status:'unknown'},{status:'pending'},{status:'creating'},{status:'review'},{status:'settled'},{payment_id:'receipt'},{released_at:'previous-release'},{gateway_transaction_id:'other'}])assert.equal(canRelease({...row,...patch},verified,shift,order),false);
 for(const state of ['pending','settled','review'])assert.throws(()=>assertRelease(row,{...verified,state},shift,order));
 for(const status of ['closing','needs_review','closed','force_closed'])assert.equal(canRelease(row,verified,{status},order),false);
 assert.equal(canRelease(row,verified,shift,{status:'paid'}),false);
 assert.equal(canRelease(row,{...verified,remote:{...verified.remote,transaction_status:'pending'}},shift,order),false);
});
test('late or contradictory status never credits a released attempt',()=>{
 assert.equal(releasedDecision(row,'settled'),null);
 const released={...row,status:'released',released_at:'fixture-release'};
 assert.equal(releasedDecision(released,'failed'),'released');
 for(const state of ['settled','pending','review'])assert.equal(releasedDecision(released,state),'review');
 assert.equal(releasedDecision({...released,status:'review'},'failed'),'review');
});
