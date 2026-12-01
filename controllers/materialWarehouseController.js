const { validationResult } = require('express-validator');
const { listStock, getStock, updateMinimum, createWarehouse } = require('../utils/inventoryResource');
const self = {};
const kind = 'warehouse';
self.index = async (req, res, next) => {
  try { return res.sendSuccess(await listStock(kind, req.user), 'Get all material warehouses successfully'); }
  catch (error) { next(error); }
};
self.indexById = async (req, res, next) => {
  try { return res.sendSuccess(await getStock(kind, req.user, req.params.id), 'Get material warehouse successfully'); }
  catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try { return res.sendSuccess(await updateMinimum(kind, req.user, req.params.id, req.body.minimum_stock), 'Material warehouse updated successfully'); }
  catch (error) { next(error); }
};
self.create = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try { return res.sendSuccess(await createWarehouse(req.user, req.body), 'Material warehouse created successfully'); }
  catch (error) { next(error); }
};
module.exports = self;
