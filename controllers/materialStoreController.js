const { validationResult } = require('express-validator');
const { listStock, getStock, updateMinimum } = require('../utils/inventoryResource');
const self = {};
const kind = 'store';
self.index = async (req, res, next) => {
  try { return res.sendSuccess(await listStock(kind, req.user), 'Get all material stores successfully'); }
  catch (error) { next(error); }
};
self.indexById = async (req, res, next) => {
  try { return res.sendSuccess(await getStock(kind, req.user, req.params.id), 'Get material store successfully'); }
  catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try { return res.sendSuccess(await updateMinimum(kind, req.user, req.params.id, req.body.minimum_stock), 'Material store updated successfully'); }
  catch (error) { next(error); }
};
module.exports = self;
