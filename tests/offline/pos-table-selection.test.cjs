'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeTableSelection,resolveSelectedTable}=require('../../utils/posTableSelection');
const table='11111111-1111-4111-8111-111111111111';
test('dine-in requires a valid table, takeaway must not reference a table',()=>{
 for(const table_id of [undefined,null,'',123,'invalid'])assert.throws(()=>normalizeTableSelection({order_type:'dine_in',table_id}),{status:422});
 assert.deepEqual(normalizeTableSelection({order_type:'dine_in',table_id:table}),{table_id:table});
 assert.deepEqual(normalizeTableSelection({order_type:'takeaway'}),{});
 assert.throws(()=>normalizeTableSelection({order_type:'takeaway',table_id:table}),{status:422});
});
test('only active tables belonging to the merchant can enter the order snapshot',async()=>{
 const txn={};
 const body={order_type:'dine_in',table_id:table};
 const selection=await resolveSelectedTable(body,'merchant-a',async(sql,args,t)=>{
  assert.match(sql,/merchant_id=:merchant AND id=:table AND active=true FOR SHARE/);
  assert.deepEqual(args,{merchant:'merchant-a',table});
  assert.equal(t,txn);
  return [{id:table,label:'Meja 01',qr_token:'not exposed'}];
 },txn);
 assert.deepEqual(selection,{id:table,label:'Meja 01'});
 await assert.rejects(()=>resolveSelectedTable(body,'merchant-b',async()=>[],txn),{status:422});
 assert.equal(await resolveSelectedTable({order_type:'takeaway'},'merchant-a',async()=>{throw Error('unexpected query');},txn),null);
});
