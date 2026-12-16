'use strict';
const {fail}=require('../utils/posSecurity');
const {pagination}=require('../utils/cashierPagination');
const jobFields='j.id,j.order_id,j.shift_id,j.kind,j.order_revision,j.created_at';
const attemptFields='id,job_id,attempt_no,status,reason,result_note,created_at,completed_at';
module.exports=({tx,terminal,shift,select,base,handle,id,clean,audit})=>{
 async function active(req,t){
  const current=await shift(req,t,await terminal(req,t));
  if(current.status!=='active')throw fail(409);
  return current;
 }
 const scope=(req,current)=>({...base(req),shift:current.id,cashier:current.cashier_user_id});
 const allowedSql="(o.status='paid' AND o.revision=j.order_revision AND (j.kind<>'kitchen_ticket' OR NOT EXISTS(SELECT 1 FROM pos_kitchen_tickets k WHERE k.merchant_id=j.merchant_id AND k.order_id=j.order_id)) AND NOT EXISTS(SELECT 1 FROM pos_qris_attempts q WHERE q.merchant_id=j.merchant_id AND q.order_id=j.order_id AND q.status NOT IN ('settled','released')))";
 async function read(req,current,jobId,t){
  const [job]=await select('SELECT '+jobFields+',j.snapshot,'+allowedSql+' AS printable FROM pos_print_jobs j JOIN pos_order_drafts o ON o.id=j.order_id AND o.merchant_id=j.merchant_id WHERE j.id=:job AND j.merchant_id=:merchant AND j.shift_id=:shift FOR UPDATE OF j,o',{...scope(req,current),job:jobId},t);
  if(!job)throw fail(404);
  return job;
 }
 async function attempts(req,current,jobId,t){
  return select('SELECT '+attemptFields+' FROM pos_print_attempts WHERE merchant_id=:merchant AND shift_id=:shift AND job_id=:job ORDER BY attempt_no DESC LIMIT 50',{...scope(req,current),job:jobId},t);
 }
 const list=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const result=await tx(req,async t=>{
   const current=await active(req,t);
   const jobs=await select('SELECT '+jobFields+',j.snapshot->>\'customer_name\' AS customer_name,'+allowedSql+' AS printable,a.status AS last_status,a.attempt_no FROM pos_print_jobs j JOIN pos_order_drafts o ON o.id=j.order_id AND o.merchant_id=j.merchant_id LEFT JOIN LATERAL (SELECT status,attempt_no FROM pos_print_attempts WHERE job_id=j.id ORDER BY attempt_no DESC LIMIT 1) a ON true WHERE j.merchant_id=:merchant AND j.shift_id=:shift ORDER BY j.created_at DESC,j.id LIMIT :limit OFFSET :offset',{...scope(req,current),limit,offset},t);
   return {jobs,page,limit};
  });res.sendSuccess(result,'POS print queue');
 });
 const detail=handle(async(req,res)=>{
  const result=await tx(req,async t=>{const current=await active(req,t),job=await read(req,current,id(req.params.id),t);return {job,attempts:await attempts(req,current,job.id,t)};});
  res.sendSuccess(result,'POS print document');
 });
 const claim=handle(async(req,res)=>{
  const jobId=id(req.params.id),attemptId=id(req.body?.idempotency_id);
  const reason=req.body?.reason==null?null:clean(req.body.reason,500);
  const result=await tx(req,async t=>{
   const current=await active(req,t),job=await read(req,current,jobId,t),args={...scope(req,current),job:jobId,attempt:attemptId,reason};
   const [old]=await select('SELECT '+attemptFields+' FROM pos_print_attempts WHERE merchant_id=:merchant AND shift_id=:shift AND job_id=:job AND id=:attempt',args,t);
   if(old){if(old.reason!==reason)throw fail(409);return {job,attempt:old,created:false};}
   if(!job.printable)throw fail(409);
   const [latest]=await attempts(req,current,jobId,t);
   if(latest?.status==='started')throw fail(409);
   const number=(latest?.attempt_no||0)+1;
   if((number===1&&reason!==null)||(number>1&&reason===null))throw fail(422);
   const [attempt]=await select('INSERT INTO pos_print_attempts(id,merchant_id,shift_id,job_id,actor_id,attempt_no,reason) VALUES(:attempt,:merchant,:shift,:job,:cashier,:number,:reason) ON CONFLICT DO NOTHING RETURNING '+attemptFields,{...args,number},t);
   if(!attempt)throw fail(409);
   await audit(req,'print.attempt_started',{job_id:jobId,attempt_id:attemptId,kind:job.kind,attempt_no:number,reason},t,current.id);
   return {job,attempt,created:true};
  });res.sendSuccess(result,'Print attempt reserved',result.created?201:200);
 });
 const finish=handle(async(req,res)=>{
  const jobId=id(req.params.id),attemptId=id(req.params.attemptId),status=req.body?.status;
  if(!['confirmed','failed','unknown'].includes(status))throw fail(422);
  const note=req.body?.note==null?null:clean(req.body.note,500);
  if(status!=='confirmed'&&!note)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t);await read(req,current,jobId,t);
   const args={...scope(req,current),job:jobId,attempt:attemptId,status,note};
   const [old]=await select('SELECT '+attemptFields+' FROM pos_print_attempts WHERE merchant_id=:merchant AND shift_id=:shift AND job_id=:job AND id=:attempt FOR UPDATE',args,t);
   if(!old)throw fail(404);
   if(old.status!=='started'){if(old.status!==status||old.result_note!==note)throw fail(409);return old;}
   const [updated]=await select('UPDATE pos_print_attempts SET status=:status,result_note=:note,completed_at=now() WHERE id=:attempt AND merchant_id=:merchant AND shift_id=:shift AND job_id=:job RETURNING '+attemptFields,args,t);
   await audit(req,'print.operator_result',{job_id:jobId,attempt_id:attemptId,status,note},t,current.id);
   return updated;
  });res.sendSuccess(result,'Operator print result recorded');
 });
 return {list,detail,claim,finish};
};
