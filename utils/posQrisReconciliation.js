'use strict';
const {fail}=require('./posSecurity');
const TERMINAL_FAILURES=['expire','cancel','deny','failure'];
function canRelease(row,verified,shift,order){
 return row.status==='failed'&&!row.released_at&&!row.payment_id&&!!row.gateway_transaction_id&&
  verified.state==='failed'&&TERMINAL_FAILURES.includes(verified.remote.transaction_status)&&
  verified.remote.transaction_id===row.gateway_transaction_id&&shift?.status==='active'&&order?.status==='pending';
}
function assertRelease(row,verified,shift,order){if(!canRelease(row,verified,shift,order))throw fail(409);}
function releasedDecision(row,state){
 if(!row.released_at)return null;
 return state==='failed'&&row.status==='released'?'released':'review';
}
module.exports={canRelease,assertRelease,releasedDecision};
