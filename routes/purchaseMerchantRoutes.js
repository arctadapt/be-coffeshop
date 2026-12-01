const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const purchaseMerchantController = require('../controllers/purchaseMerchantController');
const {
  purchaseMerchantCreateValidation,
  purchaseMerchantUpdateValidation,
  purchaseMerchantRollbackValidation,
} = require('../validation/purchaseMerchantValidation');


module.exports = (express) => {
  const routes = express.Router();

  routes.post(
    '/',
    authenticateJWT,
    authorize(['Store Manager']),
    tenant.requireActiveTenant,
    tenant.merchantBody(),
    purchaseMerchantCreateValidation,
    purchaseMerchantController.store
  );
  routes.get(
    '/all',
    authenticateJWT,
    authorize(['Store Manager', 'Warehouse Manager']),
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    purchaseMerchantController.index
  );
  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Warehouse Manager']),
    tenant.requireActiveTenant,
    purchaseMerchantUpdateValidation,
    purchaseMerchantController.update
  );
  routes.put(
    "/:id/rollback",
    authenticateJWT,
    authorize(["Warehouse Manager"]),
    tenant.requireActiveTenant,
    purchaseMerchantRollbackValidation,
    purchaseMerchantController.rollback
  );
  routes.get(
    "/history",
    authenticateJWT,
    authorize(["Owner", "Head Manager"]),
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    purchaseMerchantController.history
  );

  return routes;
};
