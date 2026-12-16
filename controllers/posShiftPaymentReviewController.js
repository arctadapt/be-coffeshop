'use strict';
const {pagination}=require('../utils/cashierPagination');
const {fail}=require('../utils/posSecurity');
// A payment belongs to the receiving shift, and a refund to the refunding shift.
// A bill may span shifts or payment channels. Never sum bill totals as shift income.
const ledger=`WITH ledger AS (
 SELECT p.id,p.order_id,p.method,p.channel_id,p.channel_snapshot,p.mode,p.reference,p.created_at,'payment' AS kind,p.amount AS amount
 FROM pos_payments p WHERE p.merchant_id=:merchant AND p.shift_id=:shift
 UNION ALL
 SELECT r.id,r.order_id,r.method,p.channel_id,p.channel_snapshot,p.mode,r.reference,r.created_at,'refund' AS kind,r.amount AS amount
 FROM pos_refunds r JOIN pos_payments p ON p.id=r.payment_id AND p.merchant_id=r.merchant_id
 WHERE r.merchant_id=:merchant AND r.shift_id=:shift
 )`;
module.exports=({tx,terminal,shift,select,base,handle})=>handle(async(req,res)=>{
 const {page,limit,offset}=pagination(req.query);
 const result=await tx(req,async t=>{
  const current=await shift(req,t,await terminal(req,t));if(current.status!=='active')throw fail(409);
  const args={...base(req),shift:current.id,limit,offset};
  const channels=await select(ledger+` SELECT method,channel_id,channel_snapshot,mode,
   COUNT(*) FILTER(WHERE kind='payment')::int AS payment_count,
   COALESCE(SUM(amount) FILTER(WHERE kind='payment'),0)::text AS received,
   COALESCE(SUM(amount) FILTER(WHERE kind='refund'),0)::text AS refunded,
   SUM(CASE WHEN kind='payment' THEN amount ELSE -amount END)::text AS net
   FROM ledger GROUP BY method,channel_id,channel_snapshot,mode ORDER BY method,channel_id NULLS FIRST,mode`,args,t);
  const [summary]=await select(ledger+` SELECT COUNT(*)::int AS entry_count,
   COUNT(DISTINCT order_id)::int AS bill_count,
   COALESCE(SUM(amount) FILTER(WHERE kind='payment'),0)::text AS received,
   COALESCE(SUM(amount) FILTER(WHERE kind='refund'),0)::text AS refunded,
   COALESCE(SUM(CASE WHEN kind='payment' THEN amount ELSE -amount END),0)::text AS net FROM ledger`,args,t);
  const entries=await select(ledger+` SELECT l.id,l.order_id,l.method,l.channel_snapshot,l.mode,l.reference,l.created_at,l.kind,l.amount::text AS amount,
   o.customer_name,o.status AS bill_status,o.snapshot->'table' AS table_info
   FROM ledger l JOIN pos_order_drafts o ON o.id=l.order_id AND o.merchant_id=:merchant ORDER BY l.created_at DESC,l.id DESC LIMIT :limit OFFSET :offset`,args,t);
  const [blockers]=await select(`SELECT
   (SELECT count(*)::int FROM pos_order_drafts WHERE merchant_id=:merchant AND service_shift_id=:shift AND status='pending') AS open_bill_count,
   (SELECT count(*)::int FROM pos_qris_attempts q JOIN pos_order_drafts o ON o.id=q.order_id AND o.merchant_id=q.merchant_id WHERE q.merchant_id=:merchant AND (q.shift_id=:shift OR o.service_shift_id=:shift) AND q.status NOT IN ('settled','released')) AS unresolved_gateway_count,
   (SELECT count(*)::int FROM pos_simulated_payment_entries WHERE merchant_id=:merchant AND shift_id=:shift) AS synthetic_entry_count,
   (SELECT count(*)::int FROM transactions WHERE merchant_id=:merchant) AS legacy_transaction_count`,args,t);
  return {shift_id:current.id,page,limit,summary,channels,entries,...blockers,noncash_settlement_verified:false};
 });res.sendSuccess(result,'Shift payment review');
});
