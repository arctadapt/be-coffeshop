const db = require('../models');
const { Op } = require('sequelize');
const { validationResult } = require('express-validator');
const { dbTransaction } = require('../utils/db');
const { assertMerchant, findOwned, denied } = require('../utils/tenantScope');
const { lockMerchant, lockMaterial, lockStock } = require('../utils/inventory');
const { pickDefined, conflict } = require('../utils/masterData');
const self = {};

self.index = async (req, res, next) => {
  try {
    assertMerchant(req.user, req.merchantId);
    const rows = await db.master_raw_material.findAll({ where: { merchant_id: req.merchantId, deletedAt: null } });
    return res.sendSuccess(rows, 'Get all raw materials successfully');
  } catch (error) { next(error); }
};
self.indexById = async (req, res, next) => {
  try {
    const record = await findOwned(req.user, 'master_raw_material', req.params.id, { merchantId: req.merchantId });
    return res.sendSuccess(record, 'Get raw material successfully');
  } catch (error) { next(error); }
};
self.create = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    const { merchant_id, name, unit } = req.body;
    assertMerchant(req.user, merchant_id);
    const record = await dbTransaction(async transaction => {
      await lockMerchant(req.user, merchant_id, transaction);
      const duplicate = await db.master_raw_material.findOne({ where: { name, merchant_id, deletedAt: null }, transaction });
      if (duplicate) throw conflict('Material name already exists');
      const material = await db.master_raw_material.create({ merchant_id, name, unit }, { transaction });
      await db.raw_material_warehouse.create({ master_raw_material_id: material.id }, { transaction });
      await db.raw_material_store.create({ master_raw_material_id: material.id }, { transaction });
      return material;
    });
    return res.sendSuccess(record, 'Raw material created successfully');
  } catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    const record = await dbTransaction(async transaction => {
      const owned = await findOwned(req.user, 'master_raw_material', req.params.id, { transaction });
      const material = await lockMaterial(req.user, owned.id, transaction, owned.merchant_id);
      if (req.body.merchant_id !== undefined && req.body.merchant_id !== material.merchant_id) throw denied();
      const values = pickDefined(req.body, ['name', 'unit']);
      if (values.name !== undefined) {
        const duplicate = await db.master_raw_material.findOne({ where: { merchant_id: material.merchant_id, name: values.name, id: { [Op.ne]: material.id }, deletedAt: null }, transaction });
        if (duplicate) throw conflict('Material name already exists');
      }
      if (values.unit !== undefined && values.unit !== material.unit) {
        const warehouse = await lockStock('warehouse', material.id, transaction);
        const store = await lockStock('store', material.id, transaction);
        if (warehouse.stock !== 0 || store.stock !== 0) throw conflict('Cannot change unit while stock exists');
        await assertNoOpenPurchases(material.id, transaction);
      }
      await material.update(values, { transaction });
      return material;
    });
    return res.sendSuccess(record, 'Raw material updated successfully');
  } catch (error) { next(error); }
};
async function assertNoOpenPurchases(id, transaction) {
  for (const kind of ['merchant', 'warehouse']) {
    const name = `purchase_${kind}`;
    const items = await db[`${name}_item`].findAll({ where: { raw_material_id: id }, attributes: [`${name}_id`], transaction });
    if (items.length && await db[name].findOne({ where: { id: { [Op.in]: items.map(item => item[`${name}_id`]) }, status: { [Op.in]: ['pending', 'approved'] }, deletedAt: null }, transaction })) throw conflict('Material has pending or reversible purchases');
  }
}
self.destroy = async (req, res, next) => {
  try {
    const record = await dbTransaction(async transaction => {
      const material = await lockMaterial(req.user, req.params.id, transaction);
      const warehouse = await lockStock('warehouse', material.id, transaction);
      const store = await lockStock('store', material.id, transaction);
      if (warehouse.stock !== 0 || store.stock !== 0) throw conflict('Cannot delete material with stock');
      await assertNoOpenPurchases(material.id, transaction);
      const deletedAt = new Date();
      await warehouse.update({ deletedAt }, { transaction });
      await store.update({ deletedAt }, { transaction });
      await material.update({ deletedAt }, { transaction });
      return material;
    });
    return res.sendSuccess(record, 'Raw material deleted successfully', 200);
  } catch (error) { next(error); }
};
module.exports = self;
