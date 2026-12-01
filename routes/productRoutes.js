const { validate } = require('../validation/masterDataValidation');
const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const productContoller = require('../controllers/productController');
const productAddonController = require('../controllers/productAddonController');
const { upload } = require('../middleware/upload');

const {
  productCreateValidation,
  productUpdateValidation,
  productAddonCreateValidation,
  productAddonUpdateValidation,
} = require('../validation/productValidation');

module.exports = (express) => {
  const routes = express.Router();

  routes.get('/addon', authenticateJWT, tenant.requireActiveTenant, productAddonController.index);
  routes.get('/addon/:id', authenticateJWT, tenant.requireActiveTenant, tenant.resource('addon'), productAddonController.indexById);
  routes.post(
    '/addon',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('product', 'product_id', 'body'),
    productAddonCreateValidation,
    validate,
    productAddonController.create
  );
  routes.put(
    '/addon/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('addon'),
    productAddonUpdateValidation,
    validate,
    productAddonController.update
  );
  routes.delete(
    '/addon/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('addon'),
    productAddonController.destroy
  );

  routes.post(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    upload.single('photo'),
    tenant.resource('category', 'category_id', 'body'),
    productCreateValidation,
    validate,
    productContoller.create
  );

  routes.get('/', authenticateJWT, tenant.requireActiveTenant, tenant.merchantHeader, productContoller.getAll);

  routes.get(
    '/:id',
    authenticateJWT,
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    tenant.resource('product'),
    productContoller.getDetail
  );

  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    upload.single('photo'),
    tenant.resource('product'), tenant.resource('category', 'category_id', 'body', true),
    productUpdateValidation,
    validate,
    productContoller.update
  );

  routes.delete(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('product'),
    productContoller.destroy
  );

  return routes;
};
