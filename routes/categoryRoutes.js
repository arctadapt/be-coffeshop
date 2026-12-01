const { validate } = require('../validation/masterDataValidation');
const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const categoryController = require('../controllers/categoryController');
const { upload } = require('../middleware/upload');
const {
  categoryCreateValidation,
  categoryUpdateValidation,
  deleteCategoryValidation,
} = require('../validation/categoryValidation');


module.exports = (express) => {
  const routes = express.Router();

  routes.post(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    upload.single('photo'),
    tenant.merchantBody(),
    categoryCreateValidation,
    validate,
    categoryController.create
  );

  routes.get('/', authenticateJWT, tenant.requireActiveTenant, tenant.merchantHeader, categoryController.getAll);

  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    upload.single('photo'),
    tenant.resource('category'), tenant.merchantBody('merchant_id', true),
    categoryUpdateValidation,
    validate,
    categoryController.update
  );

  routes.delete(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('category'),
    deleteCategoryValidation,
    validate,
    categoryController.destroy
  );

  return routes;
};
