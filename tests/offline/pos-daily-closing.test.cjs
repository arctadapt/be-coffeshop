'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {expectedClosing,reconcile}=require('../../utils/posFoundation');
const {summarizeDay,dayValue,reviewHash}=require('../../utils/posDailyClosing');
const date='2026-12-02';
const z={cash:0,qris:0,debit:0,credit:0,transfer:0};
function row(id,components,actual,mode='manual_qa'){
 const expected=expectedClosing(components);
 const comparison=reconcile(expected,actual,{cash:'Fixture difference'});
 return {id,business_date:date,status:'closed',closed_at:'2026-12-02T12:00:00Z',closing_snapshot:{...comparison,shift_id:id,business_date:date,revision:1,mode,components}};
}
test('daily consolidation separates receipt net, repeated opening cash, movements, and absolute variance',()=>{
 const a=row('a',{openingCash:200000,received:{...z,cash:100000},refunded:{...z,cash:10000},cashIn:50000,cashOut:20000},{...z,cash:315000});
 const b=row('b',{openingCash:200000,received:{...z,qris:60000},refunded:z,cashIn:0,cashOut:0},{...z,cash:205000,qris:60000});
 const result=summarizeDay([a,b],date);
 assert.equal(result.total.net_revenue,150000);
 assert.equal(result.total.opening_cash,400000);
 assert.equal(result.total.drawer_expected.cash,520000);
 assert.equal(result.total.drawer_actual.cash,520000);
 assert.equal(result.total.differences.cash,0);
 assert.equal(result.total.absolute_differences.cash,10000);
 assert.equal(result.total.discrepancy_shift_count,2);
 assert.equal(result.by_mode.manual_qa.shift_count,2);
 assert.equal(reviewHash(result),reviewHash(summarizeDay([a,b],date)));
});
test('invalid, duplicated, unfinished, or mismatched closing snapshots are rejected',()=>{
 const a=row('a',{openingCash:0,received:z,refunded:z,cashIn:0,cashOut:0},z,'simulation');
 assert.throws(()=>summarizeDay([],date));
 assert.throws(()=>summarizeDay([a,a],date));
 assert.throws(()=>summarizeDay([{...a,status:'active'}],date));
 assert.throws(()=>summarizeDay([{...a,closing_snapshot:{...a.closing_snapshot,expected:{...z,cash:10}}}],date));
 assert.throws(()=>dayValue('2026-02-30'));
 assert.equal(dayValue('2028-02-29'),'2028-02-29');
});
