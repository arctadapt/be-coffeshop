const db = require('../models');
const { dbTransaction } = require('./db');
const { assertMerchant, findOwned, denied } = require('./tenantScope');
const { normalizeMaterials, lockMerchant, lockMaterial, lockStock, moveStock, assertTransition } = require('./inventory');
const { invalid } = require('./masterData');

const modelName = kind => `purchase_${kind}`;

async function createPurchase(kind, account, body) {
  assertMerchant(account, body.merchant_id);
  const materials = normalizeMaterials(body.materials);
  return dbTransaction(async transaction => {
    await lockMerchant(account, body.merchant_id, transaction);
    for (const item of materials) await lockMaterial(account, item.id, transaction, body.merchant_id);
    const model = modelName(kind);
    const purchase = await db[model].create({ merchant_id: body.merchant_id, desc: body.desc, created_by: account.id, status: 'pending' }, { transaction });
    await db[`${model}_item`].bulkCreate(materials.map(item => ({ [`${model}_id`]: purchase.id, raw_material_id: item.id, qty: item.qty })), { transaction });
    return purchase;
  });
}

async function changePurchase(kind, account, id, target, rollback = false) {
  if (!['approved', 'rejected'].includes(target)) throw invalid('Invalid purchase status');
  return dbTransaction(async transaction => {
    const model = modelName(kind);
    const owned = await findOwned(account, model, id, { transaction });
    await lockMerchant(account, owned.merchant_id, transaction);
    const purchase = await db[model].findOne({ where: { id, merchant_id: owned.merchant_id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
    if (!purchase) throw denied();
    assertTransition(purchase.status, target, rollback);
    const items = await db[`${model}_item`].findAll({ where: { [`${model}_id`]: id }, transaction });
    const materials = normalizeMaterials(items.map(item => ({ id: item.raw_material_id, qty: item.qty })));
    for (const item of materials) {
      const material = await lockMaterial(account, item.id, transaction, purchase.merchant_id);
      if (target !== 'approved' && !rollback) continue;
      const warehouse = await lockStock('warehouse', material.id, transaction);
      const store = kind === 'merchant' ? await lockStock('store', material.id, transaction) : null;
      const direction = rollback ? -1 : 1;
      const context = { transaction, materialId: material.id, userId: account.id, note: `${rollback ? 'Rollback' : 'Restock'} purchase ${kind} ${id}` };
      await moveStock('warehouse', warehouse, item.qty * direction * (store ? -1 : 1), context);
      if (store) await moveStock('store', store, item.qty * direction, context);
    }
    await purchase.update({ status: target, approved_by: target === 'approved' ? account.id : rollback ? purchase.approved_by : null, rejected_by: target === 'rejected' ? account.id : null }, { transaction });
    return purchase;
  });
}

async function listPurchases(kind, account, merchantId) {
  assertMerchant(account, merchantId);
  const model = modelName(kind);
  const rows = await db[model].findAll({ where: { merchant_id: merchantId, deletedAt: null }, order: [['createdAt', 'DESC']], include: [{ association: 'materials', required: false, where: { merchant_id: merchantId }, through: { attributes: ['qty'] }, attributes: ['id', 'name', 'unit'] }] });
  return rows.map(row => ({ ...row.toJSON(), materials: row.materials.map(material => {
    const { [`${model}_item`]: item, ...values } = material.toJSON();
    return { ...values, qty: item.qty };
  }) }));
}

async function listHistory(kind, account, merchantId) {
  assertMerchant(account, merchantId);
  return db[`raw_material_${kind}_history`].findAll({ where: { deletedAt: null }, order: [['createdAt', 'DESC']], include: [
    { association: 'raw_material', required: true, where: { merchant_id: merchantId }, attributes: ['id', 'name', 'unit'], include: [
      { association: `${kind}_material`, required: false, where: { deletedAt: null }, attributes: ['id', 'stock', 'stock_status'] },
      { association: 'merchants', required: true, where: { id: merchantId }, attributes: ['id', 'merchant_name'] },
    ] },
    { association: 'user', attributes: ['id', 'firstName', 'lastName', 'userName', 'email'], include: [{ association: 'roles', through: { attributes: [] }, attributes: ['role_name'] }] },
  ] });
}
module.exports = { createPurchase, changePurchase, listPurchases, listHistory };
