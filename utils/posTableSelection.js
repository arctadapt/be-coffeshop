'use strict';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function invalid(){return {status:422};}
function normalizeTableSelection(body){
 if(body.order_type==='takeaway'){
  if(body.table_id!==undefined&&body.table_id!==null)throw invalid();
  return {};
 }
 if(body.order_type!=='dine_in'||typeof body.table_id!=='string'||!UUID.test(body.table_id))throw invalid();
 return {table_id:body.table_id.toLowerCase()};
}
async function resolveSelectedTable(body,merchant,select,transaction){
 const {table_id}=normalizeTableSelection(body);
 if(!table_id)return null;
 const [table]=await select('SELECT id,label FROM dining_tables WHERE merchant_id=:merchant AND id=:table AND active=true FOR SHARE',{merchant,table:table_id},transaction);
 if(!table)throw invalid();
 return {id:table.id,label:table.label};
}
module.exports={normalizeTableSelection,resolveSelectedTable};
