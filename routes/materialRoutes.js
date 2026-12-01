const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const materialController = require('../controllers/materialController');
const {
  storeMasterMaterialValidation,
  updateMasterMaterialValidation,
} = require('../validation/materialValidation');


module.exports = (express) => {
  const routes = express.Router();

  routes.get(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    materialController.index
  );

  routes.get(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    tenant.resource('master_raw_material'),
    materialController.indexById
  );

  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('master_raw_material'), tenant.merchantBody('merchant_id', true),
    updateMasterMaterialValidation,
    materialController.update
  );

  routes.post(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.merchantBody(),
    storeMasterMaterialValidation,
    materialController.create
  );

  routes.delete(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('master_raw_material'),
    materialController.destroy
  );

  return routes;
};
