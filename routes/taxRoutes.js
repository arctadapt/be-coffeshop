const { validate } = require('../validation/masterDataValidation');
const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const {
  taxCreateValidation,
  updateTaxValidation,
} = require('../validation/taxValidation');
const taxContoller = require('../controllers/taxController');


module.exports = (express) => {
  const routes = express.Router();

  routes.post(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.merchantBody(),
    taxCreateValidation,
    validate,
    taxContoller.create
  );

  routes.get(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    taxContoller.getAll
  );

  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('tax'),
    tenant.merchantBody('merchant_id', true),
    updateTaxValidation,
    validate,
    taxContoller.update
  );

  routes.patch(
    '/:id/status',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('tax'),
    taxContoller.toggleStatus
  );

  routes.delete(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('tax'),
    taxContoller.destroy
  );

  return routes;
};
