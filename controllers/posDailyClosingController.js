'use strict';
const {randomUUID}=require('node:crypto');
const {fail,verifyManagerPin}=require('../utils/posSecurity');
const {businessDate,pinFormat}=require('../utils/posFoundation');
const {dayValue,summarizeDay,reviewHash}=require('../utils/posDailyClosing');
const fields='id,business_date,finalized_by,reason,snapshot,finalized_at';
module.exports=({tx,select,exec,base,handle,clean,audit})=>{
 async function settings(req,t){
  const [row]=await select("SELECT timezone,to_char(business_day_cutoff,'HH24:MI') AS cutoff,operating_status FROM pos_branch_settings WHERE merchant_id=:merchant FOR UPDATE",base(req),t);
  if(!row)throw fail(404);
  return {...row,today:businessDate(new Date(),row.timezone,row.cutoff)};
 }
 async function read(req,date,t){
  const [row]=await select('SELECT '+fields+' FROM pos_daily_closings WHERE merchant_id=:merchant AND business_date=:date',{...base(req),date},t);
  return row||null;
 }
 async function approval(req,pin,t){
  const [manager]=await select('SELECT pin_hash FROM pos_manager_pins WHERE merchant_id=:merchant AND user_id=:actor FOR UPDATE',base(req),t);
  if(!manager||!await verifyManagerPin(req.merchantId,req.user.id,pin,manager.pin_hash))throw fail(401);
 }
 async function inspect(req,date,t,excluded=null){
  const cfg=await settings(req,t);
  if(date>cfg.today)throw fail(422);
  const args={...base(req),date,excluded};
  const [counts]=await select(`SELECT
    (SELECT count(*)::int FROM pos_shifts WHERE merchant_id=:merchant AND business_date=:date) AS shift_count,
    (SELECT count(*)::int FROM pos_shifts WHERE merchant_id=:merchant AND status IN ('active','closing','needs_review') AND id IS DISTINCT FROM CAST(:excluded AS uuid)) AS unresolved_shifts,
    (SELECT count(*)::int FROM pos_shifts WHERE merchant_id=:merchant AND business_date=:date AND status='active') AS active_shifts_for_date,
    (SELECT count(*)::int FROM pos_order_drafts o JOIN pos_shifts s ON s.merchant_id=o.merchant_id AND s.id=COALESCE(o.service_shift_id,o.shift_id) WHERE o.merchant_id=:merchant AND o.status='pending' AND s.business_date <= :date) AS pending_orders,
    (SELECT count(*)::int FROM pos_order_handovers WHERE merchant_id=:merchant AND business_date <= :date AND target_shift_id IS NULL) AS queued_handovers,
    (SELECT count(*)::int FROM pos_qris_attempts WHERE merchant_id=:merchant AND status NOT IN ('settled','released')) AS unresolved_gateway,
    (SELECT count(*)::int FROM pos_print_attempts WHERE merchant_id=:merchant AND status='started') AS open_print_attempts,
    (SELECT count(*)::int FROM transactions WHERE merchant_id=:merchant) AS legacy_transactions,
    (SELECT count(DISTINCT s.business_date)::int FROM pos_shifts s WHERE s.merchant_id=:merchant AND s.business_date < :date AND NOT EXISTS(SELECT 1 FROM pos_daily_closings d WHERE d.merchant_id=s.merchant_id AND d.business_date=s.business_date)) AS unclosed_prior_dates,
    (SELECT count(*)::int FROM pos_shifts WHERE merchant_id=:merchant AND business_date=:date AND (opened_by=:actor OR cashier_user_id=:actor)) AS own_shifts`,args,t);
  const blockers=[];
  if(!counts.shift_count)blockers.push('no_shifts');
  for(const k of ['unresolved_shifts','pending_orders','queued_handovers','unresolved_gateway','open_print_attempts','legacy_transactions','unclosed_prior_dates'])if(counts[k])blockers.push(k);
  return {cfg,counts,blockers};
 }
 async function build(req,date,t){
  const result=await inspect(req,date,t);
  if(result.blockers.length)return {...result,summary:null,review_hash:null};
  const rows=await select("SELECT id,business_date,status,closed_at,closing_snapshot FROM pos_shifts WHERE merchant_id=:merchant AND business_date=:date ORDER BY id FOR UPDATE",{...base(req),date},t);
  const summary=summarizeDay(rows,date);
  return {...result,summary,review_hash:reviewHash(summary)};
 }
 async function intent(req,date,t){
  const [row]=await select('SELECT business_date,shift_id,initiated_by,initiated_at FROM pos_daily_closing_intents WHERE merchant_id=:merchant AND business_date=:date FOR UPDATE',{...base(req),date},t);
  return row||null;
 }
 async function initiate(req,current,t){
  const date=dayValue(String(current.business_date));
  const b=await inspect(req,date,t,current.id);
  if(current.status!=='active'||b.cfg.operating_status!=='open'||b.blockers.length||await read(req,date,t)||await intent(req,date,t))throw fail(409);
  await exec('INSERT INTO pos_daily_closing_intents(merchant_id,business_date,shift_id,initiated_by) VALUES(:merchant,:date,:shift,:actor)',{...base(req),date,shift:current.id},t);
  await exec("UPDATE pos_branch_settings SET operating_status='closing',updated_at=now() WHERE merchant_id=:merchant",base(req),t);
  await audit(req,'day.closing_started',{business_date:date},t,current.id);
 }
 async function write(req,date,b,reason,source,t){
  if(b.blockers.length)throw fail(409);
  const [row]=await select('INSERT INTO pos_daily_closings(id,merchant_id,business_date,finalized_by,reason,snapshot) VALUES(:id,:merchant,:date,:actor,:reason,CAST(:snapshot AS jsonb)) RETURNING '+fields,{...base(req),id:randomUUID(),date,reason,snapshot:JSON.stringify({...b.summary,review_hash:b.review_hash,source_shift_id:source})},t);
  await exec("UPDATE pos_branch_settings SET operating_status='closed',updated_at=now() WHERE merchant_id=:merchant",base(req),t);
  await audit(req,'day.finalized',{business_date:date,daily_closing_id:row.id,shift_count:b.summary.total.shift_count,review_hash:b.review_hash},t,source);
  return row;
 }
 async function finishFromShift(req,current,t){
  const date=dayValue(String(current.business_date)),pending=await intent(req,date,t);
  if(!pending){if(req.body?.daily_close_confirmed===true)throw fail(409);return null;}
  if(pending.shift_id!==current.id||pending.initiated_by!==req.user.id||req.body?.daily_close_confirmed!==true)throw fail(409);
  const b=await build(req,date,t);
  if(b.cfg.operating_status!=='closing'||b.blockers.length)throw fail(409);
  return write(req,date,b,'Last cashier confirmed daily closing',current.id,t);
 }
 const preview=handle(async(req,res)=>{
  const date=dayValue(req.params.date);
  const result=await tx(req,async t=>{
   const saved=await read(req,date,t);if(saved)return {business_date:date,status:'closed',closing:saved};
   const b=await build(req,date,t),pending=await intent(req,date,t);
   const canInitiate=!pending&&b.cfg.operating_status==='open'&&b.counts.active_shifts_for_date===1&&b.counts.unresolved_shifts===1&&b.blockers.every(k=>k==='unresolved_shifts');
   let canRecover=false;
   if(pending&&!b.blockers.length){
    const [source]=await select("SELECT status,opened_by,cashier_user_id FROM pos_shifts WHERE merchant_id=:merchant AND id=:shift",{...base(req),shift:pending.shift_id},t);
    canRecover=source?.status==='force_closed'&&source.opened_by!==req.user.id&&source.cashier_user_id!==req.user.id;
   }
   return {business_date:date,status:pending?'closing':'open',closing_shift_id:pending?.shift_id??null,counts:b.counts,blockers:b.blockers,summary:b.summary,review_hash:b.review_hash,can_initiate:canInitiate,can_finalize:canRecover};
  });res.sendSuccess(result,'Daily closing preview');
 });
 const detail=handle(async(req,res)=>{
  const date=dayValue(req.params.date);
  const result=await tx(req,async t=>{
   const saved=await read(req,date,t);if(!saved)throw fail(404);
   const [review]=await select("SELECT count(*)::int AS unresolved_gateway_count FROM pos_qris_attempts q JOIN pos_shifts s ON s.merchant_id=q.merchant_id AND s.id=q.shift_id WHERE q.merchant_id=:merchant AND s.business_date=:date AND q.status NOT IN ('settled','released')",{...base(req),date},t);
   return {...saved,review_after_closing:review};
  });res.sendSuccess(result,'Daily closing snapshot');
 });
 const finalize=handle(async(req,res)=>{
  // Only exceptional recovery of a force-closed last shift uses manager approval.
  const date=dayValue(req.params.date),pin=req.body?.manager_pin,hash=req.body?.review_hash,reason=clean(req.body?.reason,500);
  if(!pinFormat(pin)||req.body?.confirmed!==true||typeof hash!=='string'||!(/^[0-9a-f]{64}$/).test(hash))throw fail(422);
  const result=await tx(req,async t=>{
   await approval(req,pin,t);
   const old=await read(req,date,t);
   if(old){if(old.finalized_by!==req.user.id||old.reason!==reason||old.snapshot.review_hash!==hash)throw fail(409);return {row:old,created:false};}
   const pending=await intent(req,date,t);
   if(!pending)throw fail(409);
   const [source]=await select("SELECT status,opened_by,cashier_user_id FROM pos_shifts WHERE merchant_id=:merchant AND id=:shift",{...base(req),shift:pending.shift_id},t);
   if(!source||source.status!=='force_closed'||source.opened_by===req.user.id||source.cashier_user_id===req.user.id)throw fail(403);
   const b=await build(req,date,t);
   if(b.cfg.operating_status!=='closing'||b.blockers.length||b.review_hash!==hash)throw fail(409);
   return {row:await write(req,date,b,reason,pending.shift_id,t),created:true};
  });res.sendSuccess(result.row,'Daily closing finalized',result.created?201:200);
 });
 return {preview,detail,finalize,initiate,finishFromShift};
};
