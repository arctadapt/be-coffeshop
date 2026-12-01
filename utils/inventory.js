const db = require('../models');
const { findOwned, assertMerchant, denied } = require('./tenantScope');
const { invalid, conflict } = require('./masterData');
const { getStockStatus } = require('./stock');
const MAX_STOCK = 2147483647;

function quantity(value, minimum = 1) {
  if (!['string', 'number'].includes(typeof value) || !/^\d+$/.test(String(value))) throw invalid('Quantity must be an integer');
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum || number > MAX_STOCK) throw invalid('Quantity outside allowed range');
  return number;
}

function stockValues(row, delta, minimum = row.minimum_stock) {
  if (!Number.isSafeInteger(delta)) throw invalid('Stock movement must be an integer');
  const stock = quantity(row.stock, 0) + delta;
  const threshold = quantity(minimum, 0);
  if (!Number.isSafeInteger(stock) || stock < 0 || stock > MAX_STOCK) throw conflict('Insufficient stock or stock limit exceeded');
  return { stock, minimum_stock: threshold, stock_status: getStockStatus(stock, threshold) };
}

function normalizeMaterials(items) {
  if (!Array.isArray(items) || !items.length || items.length > 100) throw invalid('Materials must contain 1–100 entries');
  const seen = new Set();
  return items.map(item => {
    const id = item?.id;
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw invalid('Invalid material ID');
    const normalizedId = id.toLowerCase();
    if (seen.has(normalizedId)) throw invalid('Duplicate material');
    seen.add(normalizedId);
    return { id: normalizedId, qty: quantity(item.qty) };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

// Serialize inventory mutations against merchant closure. Then lock material and stock rows.
async function lockMerchant(account, id, transaction) {
  assertMerchant(account, id);
  const merchant = await db.merchant.findOne({ where: { id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
  if (!merchant) throw denied();
  return merchant;
}

async function lockMaterial(account, id, transaction, merchantId) {
  const owned = await findOwned(account, 'master_raw_material', id, { merchantId, transaction });
  await lockMerchant(account, owned.merchant_id, transaction);
  const record = await db.master_raw_material.findOne({ where: { id, merchant_id: owned.merchant_id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
  if (!record) throw denied();
  return record;
}

async function lockStock(kind, materialId, transaction, required = true) {
  const rows = await db[`raw_material_${kind}`].findAll({ where: { master_raw_material_id: materialId, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE, order: [['id', 'ASC']], limit: 2 });
  if (rows.length > 1) throw conflict('Duplicate stock record');
  if (!rows.length && required) throw conflict('Stock record missing');
  return rows[0] || null;
}

async function moveStock(kind, row, delta, context) {
  const { transaction, materialId, userId, note } = context;
  const qty = quantity(Math.abs(delta));
  await row.update(stockValues(row, delta), { transaction });
  await db[`raw_material_${kind}_history`].create({ raw_material_id: materialId, type: delta > 0 ? 'in' : 'out', qty, note, user_id: userId }, { transaction });
}

function assertTransition(current, target, rollback = false) {
  if (rollback ? current !== 'approved' || target !== 'rejected' : current !== 'pending' || !['approved', 'rejected'].includes(target)) throw conflict('Invalid purchase status transition');
}

module.exports = { quantity, stockValues, normalizeMaterials, lockMerchant, lockMaterial, lockStock, moveStock, assertTransition, MAX_STOCK };
