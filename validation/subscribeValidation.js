const { body, param } = require('express-validator');
const validatePhoto = require('./validateFoto');
const { subscribe } = require('../models');
const fields = optional => {
  const field = name => optional ? body(name).optional() : body(name).exists().bail();
  return [
    field('name').isString().bail().trim().isLength({ min: 2, max: 100 }),
    field('price').isInt({ min: 0, max: 2147483647 }).toInt(),
    field('duration_in_days').isInt({ min: 1, max: 3650 }).toInt(),
    field('code_duration').isString().bail().trim().isLength({ min: 1, max: 100 }),
    field('summary').isString().bail().trim().isLength({ min: 1, max: 255 }),
    field('description').isString().bail().trim().isLength({ min: 1, max: 10000 }),
    field('merchant_limit').isInt({ min: 1, max: 10000 }).toInt(),
  ];
};
const activePlan = key => param('id').isUUID().bail().custom(async (id, { req }) => {
  const found = await subscribe.findOne({ where: { id, deletedAt: null } });
  if (!found) throw new Error('Subscription not found');
  req[key] = found;
  return true;
});
module.exports = {
  createSubsValidation: [...fields(false), body('image').custom(validatePhoto)],
  deleteSubscribeValidation: [activePlan('subscribe')],
  updateSubscribeValidation: [activePlan('subscribeData'), ...fields(true), body('image').custom((value, context) => !context.req.file || validatePhoto(value, context))],
};
