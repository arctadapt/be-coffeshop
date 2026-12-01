const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const materialStoreController = require('../controllers/materialStoreController');
const {
  updateMinimumStockStoreValidation,
} = require('../validation/materialStoreValidation');

module.exports = (express) => {
  const routes = express.Router();

  routes.get(
    '/all',
    authenticateJWT,
    authorize(['Store Manager']),
    tenant.requireActiveTenant,
    materialStoreController.index
  );
  routes.get(
    '/:id',
    authenticateJWT,
    authorize(['Store Manager']),
    tenant.requireActiveTenant,
    tenant.resource('raw_material_store'),
    materialStoreController.indexById
  );
  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Store Manager']),
    tenant.requireActiveTenant,
    tenant.resource('raw_material_store'),
    updateMinimumStockStoreValidation,
    materialStoreController.update
  );

  return routes;
};
