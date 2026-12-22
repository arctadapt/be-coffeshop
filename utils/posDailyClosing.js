'use strict';
const {createHash}=require('node:crypto');
const {METHODS,expectedClosing,reconcile}=require('./posFoundation');
const {fail}=require('./posSecurity');
const blank=()=>Object.fromEntries(METHODS.map(m=>[m,0]));
function safe(n){if(!Number.isSafeInteger(n))throw fail(409);return n;}
const add=(a,b)=>safe(safe(a)+safe(b));
const addMap=(target,source)=>{for(const m of METHODS)target[m]=add(target[m],source[m]);};
const group=()=>({shift_count:0,received:blank(),refunded:blank(),net:blank(),opening_cash:0,cash_in:0,cash_out:0,drawer_expected:blank(),drawer_actual:blank(),differences:blank(),absolute_differences:blank(),discrepancy_shift_count:0});
function dayValue(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.slice(0,4)<'1900')throw fail(422);
 const date=new Date(value+'T00:00:00.000Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)throw fail(422);
 return value;
}
function summarizeDay(rows,date){
 dayValue(date);
 if(!Array.isArray(rows)||!rows.length)throw fail(409);
 const by_mode={simulation:group(),manual_qa:group()},total=group(),seen=new Set(),shifts=[];
 for(const row of rows){
  const s=row.closing_snapshot,c=s?.components;
  if(seen.has(row.id)||!['closed','force_closed'].includes(row.status)||String(row.business_date)!==date||!s||s.shift_id!==row.id||String(s.business_date)!==date||!Object.hasOwn(by_mode,s.mode)||!c||s.canFinalize!==true)throw fail(409);
  seen.add(row.id);
  const expected=expectedClosing(c),comparison=reconcile(expected,s.actual,s.reasons);
  if(!comparison.canFinalize||METHODS.some(m=>s.expected?.[m]!==expected[m]||s.differences?.[m]!==comparison.differences[m]))throw fail(409);
  for(const g of [total,by_mode[s.mode]]){
   g.shift_count++;
   addMap(g.received,c.received);addMap(g.refunded,c.refunded);
   g.opening_cash=add(g.opening_cash,c.openingCash);g.cash_in=add(g.cash_in,c.cashIn);g.cash_out=add(g.cash_out,c.cashOut);
   addMap(g.drawer_expected,expected);addMap(g.drawer_actual,comparison.actual);addMap(g.differences,comparison.differences);
   addMap(g.absolute_differences,Object.fromEntries(METHODS.map(m=>[m,Math.abs(comparison.differences[m])])));
   if(METHODS.some(m=>comparison.differences[m]!==0))g.discrepancy_shift_count++;
  }
  shifts.push({id:row.id,status:row.status,revision:s.revision,mode:s.mode,closed_at:row.closed_at,received:c.received,refunded:c.refunded,differences:comparison.differences,reasons:comparison.reasons});
 }
 for(const g of [total,...Object.values(by_mode)]){
  for(const m of METHODS)g.net[m]=add(g.received[m],-g.refunded[m]);
  g.net_revenue=METHODS.reduce((sum,m)=>add(sum,g.net[m]),0);
 }
 return {business_date:date,mode:'qa_consolidation',total,by_mode,shifts};
}
function reviewHash(summary){return createHash('sha256').update(JSON.stringify(summary)).digest('hex');}
module.exports={dayValue,summarizeDay,reviewHash};
