const db = require('../models');
const { Op } = require('sequelize');
const { dbTransaction } = require('./db');
const { lockMerchant } = require('./inventory');
const { assertMerchant, merchantIds, denied } = require('./tenantScope');
const { invalid, conflict } = require('./masterData');
const { getCurrentDay, combineDateAndTime, isRangeWithinShift } = require('./date');
const { summarize } = require('./cashierMoney');

function validateWindow(start, end, now = new Date()) {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end || end > now) throw invalid('Recap requires a completed, positive time range');
}
async function resolveWindow(account, body, requestedMerchant, t, now) {
  if (requestedMerchant) assertMerchant(account, requestedMerchant);
  const where = { merchant_id: requestedMerchant || { [Op.in]: merchantIds(account) }, deletedAt: null };
  if (body.shift_id) where.id = body.shift_id;
  const shifts = await db.master_shift.findAll({ where, transaction: t });
  let start, end, candidates;
  if (body.shift_id) {
    const shift = shifts[0];
    if (!shift || shift.day !== getCurrentDay(now)) throw denied();
    start = combineDateAndTime(now, shift.start_time);
    end = combineDateAndTime(now, shift.end_time);
    candidates = [shift];
  } else {
    start = new Date(body.start_date);
    end = new Date(body.end_date);
    candidates = shifts.filter(s => isRangeWithinShift(s, start, end));
  }
  validateWindow(start, end, now);
  const owners = [...new Set(candidates.map(s => s.merchant_id))];
  if (owners.length !== 1) throw invalid('Select an unambiguous merchant and shift');
  return { merchantId: owners[0], start, end };
}
async function createRecap(account, body, requestedMerchant) {
  return dbTransaction(async t => {
    const now = new Date();
    const { merchantId, start, end } = await resolveWindow(account, body, requestedMerchant, t, now);
    await lockMerchant(account, merchantId, t);
    // Half-open periods avoid counting the same settlement at a shift boundary.
    const overlap = await db.transaction_summary.findOne({ where: { merchant_id: merchantId, start_date: { [Op.lt]: end }, end_date: { [Op.gt]: start } }, transaction: t });
    if (overlap) throw conflict('Recap period already covered');
    // The historic schema did not capture settlement time; do not invent one.
    const legacy = await db.transaction.findOne({ where: { merchant_id: merchantId, status_payment: 'settlement', settled_at: null, createdAt: { [Op.lt]: end } }, transaction: t });
    if (legacy) throw conflict('Legacy settlements require reconciliation before recap');
    const orders = await db.transaction.findAll({ where: { merchant_id: merchantId, status_payment: 'settlement', settled_at: { [Op.gte]: start, [Op.lt]: end } }, transaction: t });
    const lines = orders.length ? await db.transaction_product.findAll({ where: { transaction_id: { [Op.in]: orders.map(o => o.id) } }, attributes: ['qty'], transaction: t }) : [];
    const { payments, ...totals } = summarize(orders, lines);
    const summary = await db.transaction_summary.create({ merchant_id: merchantId, start_date: start, end_date: end, ...totals }, { transaction: t });
    const recorded = [];
    for (const [payment_method, amount] of Object.entries(payments)) {
      if (!amount) continue;
      await db.transaction_summary_payment.create({ transaction_summary_id: summary.id, payment_method, amount }, { transaction: t });
      recorded.push({ payment_method, amount });
    }
    return { ...summary.dataValues, payments: recorded };
  });
}
module.exports = { createRecap, validateWindow };
