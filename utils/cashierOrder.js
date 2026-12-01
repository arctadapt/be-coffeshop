const db = require('../models');
const { dbTransaction } = require('./db');
const { lockMerchant } = require('./inventory');
const { findOwned, denied } = require('./tenantScope');
const { invalid, conflict } = require('./masterData');
const money = require('./cashierMoney');
const generateOrderId = require('./generateOrderId');

async function lockRow(model, where, t) {
  const row = await model.findOne({ where, transaction: t, lock: t.LOCK.UPDATE });
  if (!row) throw denied();
  return row;
}
async function priceLines(items, merchantId, t) {
  const lines = [];
  for (const item of items) {
    const product = await lockRow(db.product, { id: item.id, deletedAt: null }, t);
    await lockRow(db.category, { id: product.category_id, merchant_id: merchantId, deletedAt: null }, t);
    const price = money.integer(product.price);
    const addons = [];
    for (const entry of item.addons) {
      const addon = await lockRow(db.addon, { id: entry.id, product_id: product.id, deletedAt: null }, t);
      const addonPrice = money.integer(addon.price);
      addons.push({ id: addon.id, name: addon.name, price: addonPrice, qty: entry.qty, subtotal: money.multiply(addonPrice, entry.qty) });
    }
    lines.push({ id: product.id, name: product.name, price, qty: item.qty, subtotal: money.multiply(price, item.qty), addons });
  }
  return lines;
}
async function createOrder(account, merchantId, body) {
  const items = money.normalizeOrder(body.products);
  return dbTransaction(async t => {
    const merchant = await lockMerchant(account, merchantId, t);
    const products = await priceLines(items, merchantId, t);
    const taxes = await db.tax.findAll({ where: { merchant_id: merchantId, is_active: true, deletedAt: null }, order: [['id', 'ASC']], transaction: t, lock: t.LOCK.UPDATE });
    const { taxes: appliedTaxes, ...totals } = money.orderTotals(products, taxes);
    const trx = await db.transaction.create({ merchant_id: merchantId, ...totals, ...money.paymentValues('cod', 0, totals.total), order_snapshot: { products, taxes: appliedTaxes, discounts: [] } }, { transaction: t });
    for (const line of products) {
      const record = await db.transaction_product.create({ transaction_id: trx.id, product_id: line.id, qty: line.qty, subtotal: line.subtotal }, { transaction: t });
      for (const addon of line.addons) await db.transaction_product_addon.create({ transaction_product_id: record.id, addon_id: addon.id, qty: addon.qty, subtotal: addon.subtotal }, { transaction: t });
    }
    for (const tax of appliedTaxes) await db.transaction_tax.create({ transaction_id: trx.id, tax_id: tax.id, amount: tax.amount }, { transaction: t });
    await db.receipt.create({ order_id: generateOrderId(merchant.merchant_name), transaction_id: trx.id, user_id: account.id, customer_name: body.customer_name, order_type: body.order_type }, { transaction: t });
    return receiptDetail(trx, t);
  });
}
async function lockOrder(account, id, t) {
  const owned = await findOwned(account, 'transaction', id, { transaction: t });
  await lockMerchant(account, owned.merchant_id, t);
  return lockRow(db.transaction, { id, merchant_id: owned.merchant_id }, t);
}
async function confirmPayment(account, id, body) {
  const ids = money.discountIds(body.discounts);
  return dbTransaction(async t => {
    const trx = await lockOrder(account, id, t);
    money.assertPending(trx);
    if (!trx.order_snapshot) throw conflict('Legacy pending order requires reconciliation');
    const discounts = [];
    for (const discountId of ids) discounts.push(await lockRow(db.discount, { id: discountId, merchant_id: trx.merchant_id, deletedAt: null }, t));
    const now = new Date();
    const { discounts: applied, ...totals } = money.discountTotals(trx, discounts, now);
    const payment = money.paymentValues(body.payment_type, body.payment_amount, totals.total);
    // Reconfirming unpaid COD replaces its discounts, never accumulates them.
    await db.transaction_discount.destroy({ where: { transaction_id: trx.id }, transaction: t });
    for (const discount of applied) await db.transaction_discount.create({ transaction_id: trx.id, discount_id: discount.id, amount: discount.amount }, { transaction: t });
    await trx.update({ ...totals, ...payment, settled_at: payment.status_payment === 'settlement' ? now : null, order_snapshot: { ...trx.order_snapshot, discounts: applied } }, { transaction: t });
    return receiptDetail(trx, t);
  });
}
async function updatePayment(account, id, body) {
  return dbTransaction(async t => {
    const trx = await lockOrder(account, id, t);
    money.assertPending(trx);
    if (body.status_payment === 'failure') {
      if (body.payment_type !== undefined || body.payment_amount !== undefined) throw invalid('Failed order cannot record a payment');
      await trx.update({ status_payment: 'failure', payment_amount: 0, return_amount: 0, settled_at: null }, { transaction: t });
    } else {
      if (!trx.order_snapshot) throw conflict('Legacy pending order requires reconciliation');
      if (body.status_payment !== 'settlement') throw invalid('Explicit settlement or failure required');
      const type = body.payment_type ?? trx.payment_type;
      const payment = money.paymentValues(type, body.payment_amount ?? trx.payment_amount, trx.total);
      if (payment.status_payment !== 'settlement') throw invalid('Select a paid payment method');
      await trx.update({ ...payment, settled_at: new Date() }, { transaction: t });
    }
    return receiptDetail(trx, t);
  });
}
async function legacyDetails(trx, t) {
  const products = [];
  const lines = await db.transaction_product.findAll({ where: { transaction_id: trx.id }, transaction: t });
  for (const line of lines) {
    const product = await db.product.findByPk(line.product_id, { transaction: t });
    const entries = await db.transaction_product_addon.findAll({ where: { transaction_product_id: line.id }, include: [{ association: 'addon', attributes: ['name'] }], transaction: t });
    products.push({ id: line.product_id, name: product?.name, price: line.subtotal / line.qty, qty: line.qty, subtotal: line.subtotal, addons: entries.map(a => ({ id: a.addon_id, name: a.addon?.name, price: a.subtotal / a.qty, qty: a.qty, subtotal: a.subtotal })) });
  }
  const related = await db.transaction.findByPk(trx.id, { include: ['taxes', 'discounts'], transaction: t });
  const format = (row, through) => ({ id: row.id, name: row.name, desc: row.desc, percentage: row.percentage, amount: row[through].amount });
  return { products, taxes: related.taxes.map(row => format(row, 'transaction_tax')), discounts: related.discounts.map(row => ({ ...format(row, 'transaction_discount'), start_date: row.start_date, end_date: row.end_date })) };
}
async function receiptDetail(trx, t) {
  const receipt = await db.receipt.findOne({ where: { transaction_id: trx.id }, include: [{ association: 'user', attributes: ['firstName', 'lastName'] }], transaction: t });
  const merchant = await db.merchant.findByPk(trx.merchant_id, { attributes: ['merchant_name', 'logo', 'address', 'phone', 'merchant_type'], transaction: t });
  const details = trx.order_snapshot || await legacyDetails(trx, t);
  return { transaction_id: trx.id, order_id: receipt?.order_id, customer_name: receipt?.customer_name, order_type: receipt?.order_type, payment_type: trx.payment_type, status_payment: trx.status_payment, payment_amount: trx.payment_amount, return_amount: trx.return_amount, datetime: trx.createdAt, settled_at: trx.settled_at, subtotal: trx.subtotal, total_tax: trx.total_tax, total_discount: trx.total_discount, total: trx.total, cashier: receipt?.user, merchant, ...details, legacy_receipt: !trx.order_snapshot };
}
module.exports = { createOrder, confirmPayment, updatePayment, receiptDetail, priceLines };
