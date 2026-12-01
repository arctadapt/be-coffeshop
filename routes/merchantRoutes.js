const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const { upload } = require('../middleware/upload');
const {
  storeMerchantValidation,
  updateMerchantValidation,
} = require('../validation/merchantValidation');
const merchantController = require('../controllers/merchantController');

module.exports = (express) => {
  const routes = express.Router();

  routes.post(
    '/',
    authenticateJWT,
    authorize(['Owner']),
    tenant.requireActiveTenant,
    upload.single('logo'),
    storeMerchantValidation,
    merchantController.store
  );

  routes.get(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    merchantController.index
  );

  routes.delete(
    '/:id',
    authenticateJWT,
    authorize(['Owner']),
    tenant.requireActiveTenant,
    tenant.resource('merchant'),
    merchantController.destroy
  );

  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Owner']),
    tenant.requireActiveTenant,
    tenant.resource('merchant'),
    upload.single('logo'),
    updateMerchantValidation,
    merchantController.update
  );

  return routes;
};
