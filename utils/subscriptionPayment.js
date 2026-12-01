const { user, subscribe, subscribe_exist, user_subscribe_exist, subscription_payment, change_subscribe } = require('../models');
const { Op } = require('sequelize');
const { randomUUID } = require('node:crypto');
const { dbTransaction } = require('./db');
const { assertIntegrationEnabled } = require('./integrationAvailability');
const { createTransaction, getTransactionStatus } = require('./midtrans');
const { OPEN, planSnapshot, assertPlanChange, nextEntitlement, verifiedState, paymentDecision } = require('./subscriptionRules');
const { conflict } = require('./masterData');
const notFound = () => Object.assign(new Error('Subscription not found'), { status: 404 });
const unavailable = () => Object.assign(new Error('Payment requires reconciliation'), { status: 503 });
const lock = transaction => ({ transaction, lock: transaction.LOCK.UPDATE });
const checkoutResponse = row => ({ orderId: row.order_id, snapToken: row.snap_token, redirectUrl: row.redirect_url });

async function reserveCheckout(account, planId) {
  return dbTransaction(async transaction => {
    const owner = await user.findOne({ where: { id: account.id, deletedAt: null }, ...lock(transaction) });
    if (!owner) throw notFound();
    const roles = await owner.getRoles({ transaction });
    if (roles.length !== 1 || roles[0].role_name !== 'Owner') throw Object.assign(new Error('Access denied'), { status: 403 });
    const links = await user_subscribe_exist.findAll({ where: { user_id: owner.id }, transaction });
    if (links.length !== 1) throw conflict('Subscription ownership must be reconciled');
    const current = await subscribe_exist.findByPk(links[0].subscribe_exist_id, lock(transaction));
    if (!current) throw notFound();
    if (await change_subscribe.findOne({ where: { subscribe_exist_id: current.id }, transaction }) || !['trial','settlement','capture'].includes(current.transaction_status)) throw conflict('Legacy subscription needs reconciliation');
    const attempts = await subscription_payment.findAll({ where: { subscribe_exist_id: current.id, status: { [Op.in]: OPEN } }, ...lock(transaction) });
    if (attempts.some(row => row.status === 'review') || attempts.length > 1) throw conflict('Payment requires reconciliation');
    if (attempts.length) {
      const pending = attempts[0];
      if (pending.subscribe_id === planId && pending.status === 'pending' && pending.snap_token && pending.redirect_url) return { existing: pending };
      throw conflict('An unresolved payment already exists');
    }
    const selected = await subscribe.findOne({ where: { id: planId, deletedAt: null }, ...lock(transaction) });
    if (!selected) throw notFound();
    const snapshot = planSnapshot(selected);
    assertPlanChange(current, snapshot, new Date());
    const attempt = await subscription_payment.create({ ...snapshot, subscribe_exist_id: current.id, order_id: `SUB-${randomUUID()}`, status: 'creating' }, { transaction });
    return { attempt, payload: { transaction_details: { order_id: attempt.order_id, gross_amount: attempt.gross_amount }, customer_details: { first_name: owner.firstName, last_name: owner.lastName, email: owner.email }, item_details: [{ id: selected.id, name: String(selected.name).slice(0, 50), quantity: 1, price: attempt.gross_amount }] } };
  });
}

async function updateReserved(id, values) {
  return dbTransaction(async transaction => {
    const attempt = await subscription_payment.findByPk(id, lock(transaction));
    if (!attempt) throw notFound();
    // A callback may have arrived while Snap creation was in flight.
    if (attempt.status === 'creating' || (values.snap_token && attempt.status === 'pending' && !attempt.snap_token)) await attempt.update(values, { transaction });
    return attempt;
  });
}
async function createCheckout(account, planId) {
  assertIntegrationEnabled('midtrans');
  const { existing, attempt, payload } = await reserveCheckout(account, planId);
  if (existing) return checkoutResponse(existing);
  let gateway;
  try { gateway = await createTransaction(payload); }
  catch (error) {
    // Network errors are ambiguous: do not create a new order automatically.
    await updateReserved(attempt.id, { status: 'unknown' });
    throw error;
  }
  const result = await updateReserved(attempt.id, { status: 'pending', snap_token: gateway.token, redirect_url: gateway.redirect_url });
  if (result.applied_at) return { orderId: result.order_id, status: result.status };
  if (!result.snap_token || result.status !== 'pending') throw unavailable();
  return checkoutResponse(result);
}

async function processNotification(orderId) {
  assertIntegrationEnabled('midtrans');
  const found = await subscription_payment.findOne({ where: { order_id: orderId } });
  if (!found) throw notFound();
  const remote = await getTransactionStatus(orderId);
  return dbTransaction(async transaction => {
    // Same subscription-before-attempt lock order as checkout creation.
    const current = await subscribe_exist.findByPk(found.subscribe_exist_id, lock(transaction));
    const payment = await subscription_payment.findByPk(found.id, lock(transaction));
    if (!current || !payment) throw notFound();
    const status = verifiedState(payment, remote);
    const decision = paymentDecision(payment, status);
    const now = new Date();
    const type = typeof remote.payment_type === 'string' ? remote.payment_type.slice(0, 80) : null;
    if (decision === 'apply') {
      const entitlement = nextEntitlement(current, payment, now);
      await current.update({ ...entitlement, transaction_status: status, payment_type: type }, { transaction });
      await payment.update({ status, payment_type: type, applied_at: now, snap_token: null, redirect_url: null }, { transaction });
    } else if (decision === 'review') {
      await payment.update({ status: 'review', payment_type: type, snap_token: null, redirect_url: null }, { transaction });
    } else if (decision === 'record') {
      await payment.update({ status, payment_type: type, ...(!OPEN.includes(status) ? { snap_token: null, redirect_url: null } : {}) }, { transaction });
    }
    return { orderId, status: payment.status };
  });
}

// Owners may reconcile their own pending order after a missed webhook. Never trust a client-supplied payment status.
async function listCheckouts(account) {
  const links = await user_subscribe_exist.findAll({ where: { user_id: account.id }, attributes: ['subscribe_exist_id'] });
  return subscription_payment.findAll({ where: { subscribe_exist_id: { [Op.in]: links.map(link => link.subscribe_exist_id) } }, attributes: ['order_id', 'subscribe_id', 'gross_amount', 'status', 'applied_at', 'createdAt'], order: [['createdAt', 'DESC']], limit: 50 });
}
async function reconcileCheckout(account, orderId) {
  assertIntegrationEnabled('midtrans');
  const attempt = await subscription_payment.findOne({ where: { order_id: orderId } });
  if (!attempt || !await user_subscribe_exist.findOne({ where: { user_id: account.id, subscribe_exist_id: attempt.subscribe_exist_id } })) throw notFound();
  return processNotification(orderId);
}
module.exports = { createCheckout, processNotification, reconcileCheckout, listCheckouts };
