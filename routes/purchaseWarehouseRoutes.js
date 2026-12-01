const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const purchaseWarehouseController = require('../controllers/purchaseWarehouseController');
const {
  purchaseWarehouseCreateValidation,
  purchaseWarehouseUpdateValidation,
  purchaseWarehouseRollbackValidation,
} = require('../validation/purchaseWarehouseValidation');


module.exports = (express) => {
  const routes = express.Router();

  routes.post(
    '/',
    authenticateJWT,
    authorize(['Warehouse Manager']),
    tenant.requireActiveTenant,
    tenant.merchantBody(),
    purchaseWarehouseCreateValidation,
    purchaseWarehouseController.store
  );
  routes.get(
    '/all',
    authenticateJWT,
    authorize(['Warehouse Manager', 'Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    purchaseWarehouseController.index
  );
  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    purchaseWarehouseUpdateValidation,
    purchaseWarehouseController.update
  );
  routes.put(
    "/:id/rollback",
    authenticateJWT,
    authorize(["Owner", "Head Manager"]),
    tenant.requireActiveTenant,
    purchaseWarehouseRollbackValidation,
    purchaseWarehouseController.rollback
  );
  routes.get(
    "/history",
    authenticateJWT,
    authorize(["Owner", "Head Manager"]),
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    purchaseWarehouseController.history
  );

  return routes;
};
