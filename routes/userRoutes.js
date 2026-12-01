const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const { upload } = require('../middleware/upload');
const {
  userStoreValidation,
  userUpdateValidation,
  userMerchantValidation,
  createUserAdmin,
} = require('../validation/userValidation');

const userController = require('../controllers/userController');

module.exports = (express) => {
  const routes = express.Router();

  routes.get(
    '/roles',
    authenticateJWT,
    authorize(['Owner']),
    tenant.requireActiveTenant,
    userController.rolesList
  );
  routes.post(
    '/',
    authenticateJWT,
    authorize(['Owner']),
    tenant.requireActiveTenant,
    upload.single('photo'),
    userStoreValidation,
    userController.store
  );
  routes.get(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    userController.index
  );
  routes.get(
    '/:id',
    authenticateJWT,
    authorize(['Owner']),
    tenant.requireActiveTenant,
    tenant.managedUser(),
    userController.show
  );
  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Owner']),
    tenant.requireActiveTenant,
    tenant.managedUser(),
    upload.single('photo'),
    userUpdateValidation,
    userController.update
  );
  routes.delete(
    '/:id',
    authenticateJWT,
    authorize(['Owner']),
    tenant.requireActiveTenant,
    tenant.managedUser(),
    userController.destroy
  );
  routes.post(
    '/assign-merchant',
    authenticateJWT,
    authorize(['Owner']),
    tenant.requireActiveTenant,
    tenant.managedUser('userId', 'body'), tenant.merchantBody('merchantId'),
    userMerchantValidation,
    userController.assignMerchant
  );
  routes.post(
    '/admin',
    authenticateJWT,
    authorize(['Super Admin']),
    createUserAdmin,
    userController.createUserAdmin
  )

  return routes;
};
