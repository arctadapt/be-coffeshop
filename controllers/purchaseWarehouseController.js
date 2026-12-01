const { validationResult } = require('express-validator');
const { createPurchase, changePurchase, listPurchases, listHistory } = require('../utils/procurement');
const self = {};
const kind = 'warehouse';

self.store = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    const result = await createPurchase(kind, req.user, req.body);
    return res.sendSuccess(result, 'Submission created successfully', 201);
  } catch (error) { next(error); }
};
self.index = async (req, res, next) => {
  try {
    return res.sendSuccess(await listPurchases(kind, req.user, req.merchantId), 'Get all purchase warehouses successfully');
  } catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    return res.sendSuccess(await changePurchase(kind, req.user, req.params.id, req.body.status), 'Submission updated successfully');
  } catch (error) { next(error); }
};
self.rollback = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    return res.sendSuccess(await changePurchase(kind, req.user, req.params.id, 'rejected', true), 'Submission rollback successfully');
  } catch (error) { next(error); }
};
self.history = async (req, res, next) => {
  try {
    return res.sendSuccess(await listHistory('warehouse', req.user, req.merchantId), 'Get Stock Warehouse history successfully');
  } catch (error) { next(error); }
};
module.exports = self;
