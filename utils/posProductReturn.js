'use strict';
const {isDeepStrictEqual}=require('node:util');
const {fail}=require('./posSecurity');
const {splitLine}=require('./posVoidQuantity');
const {orderTotals}=require('./cashierMoney');
const projection=p=>({name:p.name,qty:p.qty,addons:p.addons.map(a=>({name:a.name,qty:a.qty}))});
function returnedLines(snapshot,quantities){
 return snapshot.products.flatMap((p,i)=>{const n=quantities[i]||0;if(!n)return [p];const left=splitLine(p,n).remaining;return left?[left]:[];});
}
function quoteReturn(snapshot,tickets,history,refunded,entries){
 if(!Array.isArray(snapshot.products)||!snapshot.products.length||!tickets.length||tickets.some(t=>t.status!=='delivered'||t.correction_pending)||!isDeepStrictEqual(tickets.flatMap(t=>t.snapshot.products),snapshot.products.map(projection)))throw fail(409);
 const before={};
 for(const h of history)before[h.line_index]=(before[h.line_index]||0)+Number(h.quantity);
 const previous=orderTotals(returnedLines(snapshot,before),snapshot.taxes).total;
 if(Number(snapshot.total)-previous!==refunded)throw fail(409);
 const after={...before},items=[];
 for(const e of entries){
  const p=snapshot.products[e.line_index];
  if(!p||e.quantity>p.qty-(before[e.line_index]||0))throw fail(422);
  const part=splitLine(p,e.quantity).removed;
  after[e.line_index]=(after[e.line_index]||0)+e.quantity;
  items.push({...e,product:part});
 }
 const next=orderTotals(returnedLines(snapshot,after),snapshot.taxes).total;
 return {amount:previous-next,items};
}
module.exports={quoteReturn};
