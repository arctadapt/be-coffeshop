const { body, param } = require('express-validator');
const { normalizeOrder, discountIds, integer, paymentTypes } = require('../utils/cashierMoney');
const { invalid } = require('../utils/masterData');
const check = fn => value => { fn(value); return true; };
const transactionId = () => param('id').isUUID();
const self = {};
self.orderValidation = [
  body('customer_name').isString().bail().trim().isLength({ min: 2, max: 100 }),
  body('order_type').isIn(['takeaway', 'dine_in']),
  body('products').custom(check(normalizeOrder)),
];
self.confirmPaymentValidation = [
  transactionId(),
  body('payment_type').isIn(paymentTypes),
  body('payment_amount').optional().custom(check(integer)),
  body('discounts').optional().custom(check(discountIds)),
];
self.updatePaymentValidation = [
  transactionId(),
  body().custom((_, { req }) => {
    const allowed = req.user.role === 'Store Staff' ? ['status_payment'] : ['status_payment', 'payment_type', 'payment_amount'];
    if (Object.keys(req.body).some(key => !allowed.includes(key))) throw invalid('Unsupported payment fields');
    return true;
  }),
  body('status_payment').isIn(['settlement', 'failure']),
  body('payment_type').optional().isIn(paymentTypes),
  body('payment_amount').optional().custom(check(integer)),
];
self.getTransactionByIdValidation = [transactionId()];
self.materialRecapValidation = [body('material_id').isUUID(), body('qty_used').isInt({ min: 1, max: 2147483647 })];
self.paymentRecapValidation = [
  body('shift_id').optional().isUUID(),
  body('start_date').if(body('shift_id').not().exists()).isISO8601(),
  body('end_date').if(body('shift_id').not().exists()).isISO8601(),
];
module.exports = self;
