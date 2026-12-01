const tenant = require('../middleware/tenantMiddleware');
const warehouseController = require('../controllers/materialWarehouseController');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const {
  storeWarehouseValidation,
  updateMaterialWarehouseValidation,
} = require('../validation/materialWarehouseValidation');

module.exports = (express) => {
  const routes = express.Router();

  routes.get(
    '/all',
    authenticateJWT,
    authorize(['Warehouse Manager']),
    tenant.requireActiveTenant,
    warehouseController.index
  );
  routes.get(
    '/:id',
    authenticateJWT,
    authorize(['Warehouse Manager']),
    tenant.requireActiveTenant,
    tenant.resource('raw_material_warehouse'),
    warehouseController.indexById
  );
  routes.post(
    '/',
    authenticateJWT,
    authorize(['Warehouse Manager']),
    tenant.requireActiveTenant,
    tenant.resource('master_raw_material', 'master_raw_material_id', 'body'),
    storeWarehouseValidation,
    warehouseController.create
  );
  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Warehouse Manager']),
    tenant.requireActiveTenant,
    tenant.resource('raw_material_warehouse'),
    updateMaterialWarehouseValidation,
    warehouseController.update
  );
  return routes;
};
