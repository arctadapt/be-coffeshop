'use strict';
const {fail}=require('../utils/posSecurity');
const {pagination}=require('../utils/cashierPagination');
const {confirmed,enqueue}=require('../utils/posKitchen');
const fields='id,order_id,origin_order_id,order_revision,kind,snapshot,table_info,status,revision,notice,created_at,updated_at,accepted_at,correction_pending,correction_note,correction_ack_at';
const transitions={new:'preparing',preparing:'ready',ready:'delivered'};
module.exports=({tx,terminal,shift,select,base,handle,id,audit,assertKitchen})=>{
 async function active(req,t){const current=await shift(req,t,await terminal(req,t));if(current.status!=='active')throw fail(409);return current;}
 async function kitchenActor(req,t){if(req.user.role==='Store Staff'){await assertKitchen(req,t);return {id:null};}return active(req,t);}
 const confirm=handle(async(req,res)=>{
  const order=id(req.params.id),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t),scope={...base(req),order,shift:current.id};
   const [row]=await select("SELECT id,revision,status,customer_name,order_type,snapshot FROM pos_order_drafts WHERE merchant_id=:merchant AND id=:order AND service_shift_id=:shift FOR UPDATE",scope,t);
   if(!row)throw fail(404);
   if(row.revision!==revision||!['pending','paid'].includes(row.status))throw fail(409);
   const [blocked]=await select("SELECT id FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND status NOT IN ('settled','released') LIMIT 1",scope,t);if(blocked)throw fail(409);
   if(await confirmed(select,scope,t))return {created:false};
   const [printed]=await select("SELECT a.id FROM pos_print_jobs j JOIN pos_print_attempts a ON a.job_id=j.id WHERE j.merchant_id=:merchant AND j.order_id=:order AND j.kind='kitchen_ticket' LIMIT 1",scope,t);if(printed)throw fail(409);
   const ticket=await enqueue(select,scope,row,row.snapshot.products,'initial',t);
   if(!ticket)throw fail(409);
   await audit(req,'kitchen.order_confirmed',{order_id:order,ticket_id:ticket.id,revision},t,current.id);
   return {created:true,ticket_id:ticket.id};
  });res.sendSuccess(result,'Kitchen confirmation',result.created?201:200);
 });
 const list=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const result=await tx(req,async t=>{
   await kitchenActor(req,t);
   const tickets=await select("SELECT "+fields+",(status='new' AND created_at<=now()-interval '2 minutes') AS overdue FROM pos_kitchen_tickets WHERE merchant_id=:merchant AND (status IN ('new','preparing','ready') OR correction_pending=true) ORDER BY correction_pending DESC,created_at,id LIMIT :limit OFFSET :offset",{...base(req),limit,offset},t);
   const [counts]=await select("SELECT count(*) FILTER(WHERE status='new' AND created_at<=now()-interval '2 minutes')::int AS overdue_count FROM pos_kitchen_tickets WHERE merchant_id=:merchant",base(req),t);
   return {tickets,page,limit,...counts};
  });res.sendSuccess(result,'Kitchen queue');
 });
 const advance=handle(async(req,res)=>{
  const ticket=id(req.params.id),revision=req.body?.revision,status=req.body?.status;
  if(!Number.isSafeInteger(revision)||revision<1||!Object.values(transitions).includes(status))throw fail(422);
  const result=await tx(req,async t=>{
   const current=await kitchenActor(req,t),args={...base(req),ticket,revision,status};
   const [old]=await select("SELECT "+fields+" FROM pos_kitchen_tickets WHERE merchant_id=:merchant AND id=:ticket FOR UPDATE",args,t);
   if(!old)throw fail(404);
   if(old.correction_pending||old.revision!==revision||transitions[old.status]!==status)throw fail(409);
   const [row]=await select("UPDATE pos_kitchen_tickets SET status=:status,revision=revision+1,accepted_at=CASE WHEN :status = 'preparing' THEN now() ELSE accepted_at END,updated_at=now() WHERE merchant_id=:merchant AND id=:ticket RETURNING "+fields,args,t);
   await audit(req,'kitchen.status_changed',{ticket_id:ticket,from:old.status,to:status,revision:row.revision},t,current.id);return row;
  });res.sendSuccess(result,'Kitchen status updated');
 });
 const acknowledge=handle(async(req,res)=>{
  const ticket=id(req.params.id),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await kitchenActor(req,t),args={...base(req),ticket,revision};
   const [old]=await select('SELECT '+fields+' FROM pos_kitchen_tickets WHERE merchant_id=:merchant AND id=:ticket FOR UPDATE',args,t);
   if(!old)throw fail(404);
   if(!old.correction_pending||old.revision!==revision)throw fail(409);
   const [row]=await select('UPDATE pos_kitchen_tickets SET correction_pending=false,correction_ack_at=now(),correction_ack_by=:actor,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND id=:ticket RETURNING '+fields,args,t);
   await audit(req,'kitchen.correction_acknowledged',{ticket_id:ticket,revision:row.revision,note:old.correction_note},t,current.id);
   return row;
  });res.sendSuccess(result,'Kitchen correction acknowledged');
 });
 return {confirm,list,advance,acknowledge};
};
