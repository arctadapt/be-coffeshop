'use strict';
const {randomUUID}=require('node:crypto');
const {fail}=require('./posSecurity');
async function confirmed(select,scope,t){
 const [row]=await select("SELECT id FROM pos_kitchen_tickets WHERE merchant_id=:merchant AND order_id=:order LIMIT 1",scope,t);return !!row;
}
async function enqueue(select,scope,row,products,kind,t){
 if(!Array.isArray(products)||!products.length)throw fail(422);
 const snapshot={products:products.map(p=>({name:p.name,qty:p.qty,addons:p.addons.map(a=>({name:a.name,qty:a.qty}))})),customer_name:row.customer_name,order_type:row.order_type};
 const [ticket]=await select("INSERT INTO pos_kitchen_tickets(id,merchant_id,order_id,origin_order_id,order_revision,kind,snapshot,table_info) VALUES(:id,:merchant,:order,:order,:revision,:kind,CAST(:snapshot AS jsonb),CAST(:table AS jsonb)) ON CONFLICT(merchant_id,origin_order_id,order_revision,kind) DO NOTHING RETURNING id",{...scope,id:randomUUID(),revision:row.revision,kind,snapshot:JSON.stringify(snapshot),table:JSON.stringify(row.snapshot.table||null)},t);
 return ticket||null;
}
async function relocate(select,scope,order,target,table,note,t){
 await select("UPDATE pos_kitchen_tickets SET order_id=:target,table_info=CAST(:table AS jsonb),notice=:note,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND order_id=:order RETURNING id",{...scope,order,target,table:JSON.stringify(table),note},t);
}
module.exports={confirmed,enqueue,relocate};
