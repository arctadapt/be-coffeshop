const { validationResult } = require('express-validator');
const { subscribe } = require('../models');
const { dbTransaction } = require('../utils/db');
const { withMasterImage } = require('../utils/masterImage');
const { pickDefined, conflict } = require('../utils/masterData');
const fields = ['name', 'price', 'duration_in_days', 'code_duration', 'summary', 'description', 'merchant_limit'];
const activePlan = async (id, transaction) => {
  const plan = await subscribe.findOne({ where: { id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
  if (!plan) throw Object.assign(new Error('Subscription not found'), { status: 404 });
  return plan;
};
let self = {};
self.createSubscription = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    const created = await withMasterImage(req, null, image_path => dbTransaction(transaction => subscribe.create({ ...pickDefined(req.body, fields), image_path }, { transaction })));
    res.sendSuccess(created, 'Subscribe created successfully', 201);
  } catch (error) { next(error); }
};
self.getSubscribes = async (req, res, next) => {
  try {
    const data = await subscribe.findAll({ where: { deletedAt: null }, order: [['price', 'ASC'], ['id', 'ASC']] });
    res.sendSuccess(data, 'Get all subscribes successfully');
  } catch (error) { next(error); }
};
self.deleteSubscribe = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    const data = await dbTransaction(async transaction => {
      const plan = await activePlan(req.params.id, transaction);
      return plan.update({ deletedAt: new Date() }, { transaction });
    });
    res.sendSuccess(data, 'Subscribe deleted successfully');
  } catch (error) { next(error); }
};
self.updateSubscribe = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    const previous = req.subscribeData.image_path;
    const data = await withMasterImage(req, previous, image_path => dbTransaction(async transaction => {
      const plan = await activePlan(req.params.id, transaction);
      if (req.file && plan.image_path !== previous) throw conflict('Subscription image changed; retry');
      return plan.update({ ...pickDefined(req.body, fields), ...(req.file ? { image_path } : {}) }, { transaction });
    }));
    res.sendSuccess(data, 'Subscribe updated successfully');
  } catch (error) { next(error); }
};
module.exports = self;
