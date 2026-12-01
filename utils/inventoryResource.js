const db = require('../models');
const { activeMerchantWhere, findOwned, denied } = require('./tenantScope');
const { dbTransaction } = require('./db');
const { lockMaterial, lockStock, stockValues, quantity, moveStock } = require('./inventory');
const { conflict } = require('./masterData');

const includeMaterial = account => ({ association: 'raw_material', required: true, where: activeMerchantWhere(account), attributes: ['id', 'name', 'unit'] });
const listStock = (kind, account) => db[`raw_material_${kind}`].findAll({ where: { deletedAt: null }, include: [includeMaterial(account)] });
async function getStock(kind, account, id) {
  await findOwned(account, `raw_material_${kind}`, id);
  const stock = await db[`raw_material_${kind}`].findOne({ where: { id, deletedAt: null }, include: [includeMaterial(account)] });
  if (!stock) throw denied();
  return stock;
}
async function updateMinimum(kind, account, id, minimum) {
  const threshold = quantity(minimum, 0);
  return dbTransaction(async transaction => {
    const record = await findOwned(account, `raw_material_${kind}`, id, { transaction });
    await lockMaterial(account, record.master_raw_material_id, transaction);
    const stock = await lockStock(kind, record.master_raw_material_id, transaction);
    if (stock.id !== id) throw conflict('Stock record changed');
    await stock.update(stockValues(stock, 0, threshold), { transaction });
    return stock;
  });
}
async function createWarehouse(account, body) {
  const initial = quantity(body.stock, 0);
  const threshold = quantity(body.minimum_stock, 0);
  return dbTransaction(async transaction => {
    const material = await lockMaterial(account, body.master_raw_material_id, transaction);
    if (await lockStock('warehouse', material.id, transaction, false)) throw conflict('Warehouse stock already exists');
    const stock = await db.raw_material_warehouse.create({ master_raw_material_id: material.id, ...stockValues({ stock: 0, minimum_stock: threshold }, 0) }, { transaction });
    if (initial) await moveStock('warehouse', stock, initial, { transaction, materialId: material.id, userId: account.id, note: 'Initial warehouse stock' });
    return stock;
  });
}
async function recapMaterial(account, id, used) {
  const qty = quantity(used);
  return dbTransaction(async transaction => {
    const material = await lockMaterial(account, id, transaction);
    const stock = await lockStock('store', id, transaction);
    await moveStock('store', stock, -qty, { transaction, materialId: id, userId: account.id, note: 'Recap merchant material' });
    await material.reload({ transaction, include: [{ association: 'store_material', where: { deletedAt: null }, required: true }] });
    return material;
  });
}
module.exports = { listStock, getStock, updateMinimum, createWarehouse, recapMaterial };
