'use strict';
const {randomUUID}=require('node:crypto');
const {fail}=require('../utils/posSecurity');
const {pagination}=require('../utils/cashierPagination');
module.exports=({tx,terminal,shift,select,base,handle,id,audit})=>{
 async function active(req,t){
  const current=await shift(req,t,await terminal(req,t));
  if(current.status!=='active')throw fail(409);
  const [settings]=await select('SELECT operating_status FROM pos_branch_settings WHERE merchant_id=:merchant',base(req),t);
  if(settings?.operating_status!=='open')throw fail(409);
  return current;
 }
 async function queueForClosing(req,current,t){
  if(current.status!=='active')throw fail(409);
  const args={...base(req),shift:current.id,date:current.business_date};
  const rows=await select("SELECT id,revision FROM pos_order_drafts WHERE merchant_id=:merchant AND service_shift_id=:shift AND status='pending' ORDER BY id FOR UPDATE",args,t);
  for(const row of rows){
   const scope={...args,order:row.id};
   const [blocked]=await select("SELECT id FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND status NOT IN ('settled','released') LIMIT 1",scope,t);
   if(blocked)throw fail(409);
   const [changed]=await select("UPDATE pos_order_drafts SET service_shift_id=NULL,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND id=:order AND service_shift_id=:shift AND status='pending' RETURNING revision",scope,t);
   if(!changed)throw fail(409);
   const [entry]=await select('INSERT INTO pos_order_handovers(id,merchant_id,order_id,source_shift_id,business_date,queued_by,queued_revision) VALUES(:id,:merchant,:order,:shift,:date,:actor,:revision) RETURNING id',{...scope,id:randomUUID(),revision:changed.revision},t);
   await audit(req,'order.handover_queued',{order_id:row.id,handover_id:entry.id,revision:changed.revision},t,current.id);
  }
  return rows.length;
 }
 const preview=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const data=await tx(req,async t=>{
   const current=await active(req,t),args={...base(req),shift:current.id,limit,offset};
   const [counts]=await select(`SELECT count(*)::int AS pending_count, count(*) FILTER(WHERE EXISTS(
    SELECT 1 FROM pos_qris_attempts q WHERE q.merchant_id=o.merchant_id AND q.order_id=o.id AND q.status NOT IN ('settled','released')
   ))::int AS blocked_order_count
   FROM pos_order_drafts o WHERE o.merchant_id=:merchant AND o.service_shift_id=:shift AND o.status='pending'`,args,t);
   const [gateway]=await select(`SELECT count(*)::int AS unresolved_gateway_count FROM pos_qris_attempts q
    JOIN pos_order_drafts o ON o.id=q.order_id AND o.merchant_id=q.merchant_id
    WHERE q.merchant_id=:merchant AND (q.shift_id=:shift OR o.service_shift_id=:shift) AND q.status NOT IN ('settled','released')`,args,t);
   const [prints]=await select("SELECT count(*)::int AS open_print_count FROM pos_print_attempts WHERE merchant_id=:merchant AND shift_id=:shift AND status='started'",args,t);
   const orders=await select(`SELECT o.id,o.customer_name,o.order_type,o.revision,o.snapshot->>'total' AS total,
    COALESCE((SELECT SUM(p.amount) FROM pos_payments p WHERE p.merchant_id=o.merchant_id AND p.order_id=o.id),0)::text AS paid,
    EXISTS(SELECT 1 FROM pos_qris_attempts q WHERE q.merchant_id=o.merchant_id AND q.order_id=o.id AND q.status NOT IN ('settled','released')) AS gateway_unresolved
    FROM pos_order_drafts o WHERE o.merchant_id=:merchant AND o.service_shift_id=:shift AND o.status='pending'
    ORDER BY o.created_at,o.id LIMIT :limit OFFSET :offset`,args,t);
   return {shift_id:current.id,page,limit,orders,...counts,...gateway,...prints,requires_handover:counts.pending_count>0,can_queue:gateway.unresolved_gateway_count===0&&prints.open_print_count===0};
  });res.sendSuccess(data,'Handover preview (order metadata only)');
 });
 const list=handle(async(req,res)=>{
  const {page,limit,offset}=pagination(req.query);
  const data=await tx(req,async t=>{
   const current=await active(req,t);
   const rows=await select(`SELECT h.id,h.order_id,h.source_shift_id,h.business_date,h.queued_revision,h.queued_at,o.customer_name,o.order_type,o.snapshot->>'total' AS total,
   COALESCE((SELECT SUM(p.amount) FROM pos_payments p WHERE p.merchant_id=o.merchant_id AND p.order_id=o.id),0)::text AS paid
   FROM pos_order_handovers h JOIN pos_order_drafts o ON o.merchant_id=h.merchant_id AND o.id=h.order_id
   JOIN pos_shifts s ON s.merchant_id=h.merchant_id AND s.id=h.source_shift_id
   WHERE h.merchant_id=:merchant AND h.target_shift_id IS NULL AND h.business_date=:date AND h.source_shift_id<>:shift AND s.status IN ('closed','force_closed') AND o.status='pending' AND o.service_shift_id IS NULL
   AND NOT EXISTS(SELECT 1 FROM pos_qris_attempts q WHERE q.merchant_id=o.merchant_id AND q.order_id=o.id AND q.status NOT IN ('settled','released'))
   ORDER BY h.queued_at,h.id LIMIT :limit OFFSET :offset`,{...base(req),shift:current.id,date:current.business_date,limit,offset},t);
   return {orders:rows,page,limit};
  });res.sendSuccess(data,'Branch handover queue');
 });
 const claim=handle(async(req,res)=>{
  const handover=id(req.params.id),revision=req.body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1||req.body?.confirmed!==true)throw fail(422);
  const result=await tx(req,async t=>{
   const current=await active(req,t),args={...base(req),shift:current.id,handover,date:current.business_date};
   const [row]=await select('SELECT h.*,s.status AS source_status FROM pos_order_handovers h JOIN pos_shifts s ON s.merchant_id=h.merchant_id AND s.id=h.source_shift_id WHERE h.merchant_id=:merchant AND h.id=:handover FOR UPDATE OF h,s',args,t);
   if(!row)throw fail(404);
   if(row.target_shift_id){if(row.target_shift_id!==current.id||row.queued_revision!==revision)throw fail(409);return {order_id:row.order_id,revision:row.claimed_revision,created:false};}
   if(row.source_shift_id===current.id||String(row.business_date)!==String(current.business_date)||!['closed','force_closed'].includes(row.source_status)||row.queued_revision!==revision)throw fail(409);
   const scope={...args,order:row.order_id,revision};
   const [blocked]=await select("SELECT id FROM pos_qris_attempts WHERE merchant_id=:merchant AND order_id=:order AND status NOT IN ('settled','released') LIMIT 1",scope,t);
   if(blocked)throw fail(409);
   const [changed]=await select("UPDATE pos_order_drafts SET service_shift_id=:shift,revision=revision+1,updated_at=now() WHERE merchant_id=:merchant AND id=:order AND service_shift_id IS NULL AND status='pending' AND revision=:revision RETURNING revision",scope,t);
   if(!changed)throw fail(409);
   await select('UPDATE pos_order_handovers SET target_shift_id=:shift,claimed_by=:actor,claimed_at=now(),claimed_revision=:next WHERE id=:handover AND merchant_id=:merchant AND target_shift_id IS NULL RETURNING id',{...scope,next:changed.revision},t);
   await audit(req,'order.handover_claimed',{order_id:row.order_id,handover_id:handover,source_shift_id:row.source_shift_id,revision:changed.revision},t,current.id);
   return {order_id:row.order_id,revision:changed.revision,created:true};
  });res.sendSuccess(result,'Handover accepted',result.created?201:200);
 });
 return {queueForClosing,preview,list,claim};
};
