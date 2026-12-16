'use strict';
const {randomUUID}=require('node:crypto');
const {fail}=require('./posSecurity');
const {rupiah}=require('./posFoundation');
function documents(order,payments,merchantName){
 if(order.status!=='paid'||!order.paid_at||!Array.isArray(order.snapshot?.products))throw fail(409);
 const total=rupiah(Number(order.snapshot.total));
 const itemRefund=rupiah(order.snapshot.item_void_refund_total??0);
 if(!total||payments.reduce((s,p)=>s+Number(p.amount),0)-itemRefund!==total)throw fail(409);
 const common={order_id:order.id,order_revision:order.revision,customer_name:order.customer_name,order_type:order.order_type,...(order.snapshot.table?{table:order.snapshot.table}:{}),paid_at:order.paid_at,merchant_name:merchantName,mode:'qa'};
 const products=order.snapshot.products.map(p=>({name:p.name,qty:p.qty,price:p.price,subtotal:p.subtotal,addons:p.addons.map(a=>({name:a.name,qty:a.qty,price:a.price,subtotal:a.subtotal}))}));
 return {
  paid_receipt:{...common,products,subtotal:order.snapshot.subtotal,total_tax:order.snapshot.total_tax,total,...(itemRefund?{item_void_refund_total:itemRefund}:{}),payments:payments.map(p=>({method:p.method,mode:p.mode,amount:Number(p.amount),tendered:Number(p.tendered),change_amount:Number(p.change_amount),...(p.channel_snapshot?{channel:p.channel_snapshot}:{})}))},
  kitchen_ticket:{...common,products:products.map(p=>({name:p.name,qty:p.qty,addons:p.addons.map(a=>({name:a.name,qty:a.qty}))}))}
 };
}
async function enqueuePaidDocuments(select,scope,t){
 const [order]=await select("SELECT id,shift_id,status,revision,customer_name,order_type,paid_at,snapshot FROM pos_order_drafts WHERE merchant_id=:merchant AND id=:order AND service_shift_id=:shift",scope,t);
 const [merchant]=await select('SELECT merchant_name FROM merchants WHERE id=:merchant',scope,t);
 const payments=await select('SELECT method,mode,amount,tendered,change_amount,channel_snapshot FROM pos_payments WHERE merchant_id=:merchant AND order_id=:order ORDER BY created_at,id',scope,t);
 if(!order||!merchant)throw fail(409);
 if(order.snapshot.item_void_refund_total){const [refunds]=await select('SELECT COALESCE(SUM(amount),0)::text AS total FROM pos_refunds WHERE merchant_id=:merchant AND order_id=:order',scope,t);if(Number(refunds.total)!==order.snapshot.item_void_refund_total)throw fail(409);}
 const docs=documents(order,payments,merchant.merchant_name);
 for(const [kind,snapshot] of Object.entries(docs)){
  await select('INSERT INTO pos_print_jobs(id,merchant_id,order_id,shift_id,kind,snapshot,order_revision) VALUES(:id,:merchant,:order,:shift,:kind,CAST(:snapshot AS jsonb),:revision) ON CONFLICT(merchant_id,order_id,kind) DO NOTHING RETURNING id',{...scope,id:randomUUID(),kind,snapshot:JSON.stringify(snapshot),revision:order.revision},t);
 }
}
module.exports={documents,enqueuePaidDocuments};
