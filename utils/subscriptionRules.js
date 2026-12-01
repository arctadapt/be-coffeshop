const { integer } = require('./cashierMoney');
const { invalid, conflict } = require('./masterData');
const OPEN = ['creating', 'unknown', 'pending', 'review'];
const PAID = ['settlement', 'capture'];
const TERMINAL = ['deny', 'cancel', 'expire', 'failure'];
const REVERSAL = ['refund', 'partial_refund', 'chargeback', 'partial_chargeback'];
const DAY = 86400000;
function planSnapshot(plan) {
  return { subscribe_id: plan.id, gross_amount: integer(plan.price, 1), duration_in_days: integer(plan.duration_in_days, 1), merchant_limit: integer(plan.merchant_limit, 1) };
}
function amount(value) {
  if (!['string','number'].includes(typeof value) || !/^\d+(?:\.0{1,2})?$/.test(String(value))) throw invalid('Invalid Rupiah amount');
  return integer(String(value).split('.')[0]);
}
function verifiedState(payment, remote) {
  if (remote.order_id !== payment.order_id || amount(remote.gross_amount) !== payment.gross_amount || (remote.currency && remote.currency !== 'IDR')) throw invalid('Payment does not match stored order');
  const status = remote.transaction_status;
  if (status === 'settlement' && (!remote.fraud_status || remote.fraud_status === 'accept')) return 'settlement';
  if (status === 'capture' && remote.fraud_status === 'accept') return 'capture';
  if (REVERSAL.includes(status)) return 'review';
  if (TERMINAL.includes(status)) return status;
  if (['pending','authorize','capture','settlement'].includes(status)) return 'pending';
  throw invalid('Unknown payment status');
}
function activePaid(plan, now) {
  return PAID.includes(plan.transaction_status) && new Date(plan.end_date) > now;
}
function assertPlanChange(current, selected, now) {
  if (activePaid(current, now) && current.subscribe_id !== selected.subscribe_id) throw conflict('Active paid plan must expire before switching packages');
}
function nextEntitlement(current, attempt, now) {
  assertPlanChange(current, attempt, now);
  const renewing = activePaid(current, now) && current.subscribe_id === attempt.subscribe_id;
  const start = renewing ? new Date(current.start_date) : now;
  const base = renewing ? new Date(current.end_date) : now;
  const end = new Date(base.getTime() + attempt.duration_in_days * DAY);
  if (!Number.isFinite(end.getTime())) throw invalid('Invalid subscription duration');
  return { subscribe_id: attempt.subscribe_id, start_date: start, end_date: end, merchant_limit_snapshot: attempt.merchant_limit, order_id: attempt.order_id, gross_amount: attempt.gross_amount, snap_token: null };
}
// Once an entitlement was applied, callback replay never extends it again.
function paymentDecision(payment, state) {
  if (payment.applied_at) return state === 'review' ? 'review' : 'ignore';
  if (payment.status === 'review') return 'ignore';
  if (TERMINAL.includes(payment.status)) return PAID.includes(state) ? 'review' : 'ignore';
  return PAID.includes(state) ? 'apply' : 'record';
}
module.exports = { OPEN, PAID, planSnapshot, amount, verifiedState, assertPlanChange, nextEntitlement, paymentDecision };
