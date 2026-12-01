const { body, param } = require('express-validator');
const self = {};
self.purchaseMerchantCreateValidation = [
  body('merchant_id').isUUID(),
  body('desc').isString().bail().trim().notEmpty().isLength({ max: 2000 }),
  body('materials').isArray({ min: 1, max: 100 }),
  body('materials.*.id').isUUID(),
  body('materials.*.qty').isInt({ min: 1, max: 2147483647 }),
];
self.purchaseMerchantUpdateValidation = [param('id').isUUID(), body('status').isIn(['approved', 'rejected'])];
self.purchaseMerchantRollbackValidation = [param('id').isUUID()];
module.exports = self;
