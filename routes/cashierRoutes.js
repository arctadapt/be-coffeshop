const { validationResult } = require('express-validator');
const validate = (req, res, next) => {
  const errors = validationResult(req);
  return errors.isEmpty() ? next() : next({ status: 422, errors: errors.array() });
};
const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const cashierController = require('../controllers/cashierController');
const {
  orderValidation,
  confirmPaymentValidation,
  updatePaymentValidation,
  getTransactionByIdValidation,
  materialRecapValidation,
  paymentRecapValidation,
} = require('../validation/cashierValidation');


module.exports = (express) => {
  const routes = express.Router();

  routes.post(
    '/create-order',
    authenticateJWT,
    authorize(['Store Staff']),
    tenant.requireActiveTenant,
    orderValidation,
    validate,
    tenant.cashierOrder,
    cashierController.createOrder
  );
  routes.put(
    '/:id/confirm-payment',
    authenticateJWT,
    authorize(['Store Staff', 'Store Manager']),
    tenant.requireActiveTenant,
    confirmPaymentValidation,
    validate,
    tenant.resource('transaction'),
    cashierController.confirmPayment
  );
  routes.put(
    '/:id/update-payment',
    authenticateJWT,
    authorize(['Store Staff', 'Store Manager']),
    tenant.requireActiveTenant,
    updatePaymentValidation,
    validate,
    tenant.resource('transaction'),
    cashierController.updatePayment
  );
  routes.get(
    '/transaction',
    authenticateJWT,
    authorize(['Store Staff', 'Store Manager', 'Head Manager', 'Owner']),
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    cashierController.getTransaction
  );
  routes.get(
    '/transaction/:id',
    authenticateJWT,
    authorize(['Store Staff', 'Store Manager', 'Head Manager', 'Owner']),
    tenant.requireActiveTenant,
    getTransactionByIdValidation,
    validate,
    tenant.resource('transaction'),
    cashierController.getTransactionDetail
  );
  routes.put(
    '/material-recap',
    authenticateJWT,
    authorize(['Store Manager']),
    tenant.requireActiveTenant,
    tenant.resource('master_raw_material', 'material_id', 'body'),
    materialRecapValidation,
    cashierController.materialRecap
  );
  routes.post(
    '/payment-recap',
    authenticateJWT,
    authorize(['Store Manager']),
    tenant.requireActiveTenant,
    paymentRecapValidation,
    validate,
    tenant.resource('master_shift', 'shift_id', 'body', true),
    cashierController.paymentRecap
  )

  return routes;
};
