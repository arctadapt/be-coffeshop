const { validate } = require('../validation/masterDataValidation');
const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const {
  masterShiftCreateValidation,
  updateShiftValidation,
  userShiftValidation,
  userShiftUpdateValidation,
} = require('../validation/masterShiftValidation');
const masterShiftController = require('../controllers/masterShiftController');

module.exports = (express) => {
  const routes = express.Router();

  routes.put(
    '/assign/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.shiftAssignment,
    userShiftUpdateValidation,
    validate,
    masterShiftController.assignShiftUpdate
  );

  routes.post(
    '/assign',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.shiftAssignment,
    userShiftValidation,
    validate,
    masterShiftController.assignShift
  );

  routes.post(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.merchantBody(),
    masterShiftCreateValidation,
    validate,
    masterShiftController.create
  );

  routes.get(
    '/',
    authenticateJWT,
    tenant.requireActiveTenant,
    masterShiftController.getAll
  );

  routes.get(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('master_shift'),
    masterShiftController.getById
  );

  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('master_shift'), tenant.merchantBody('merchant_id', true),
    updateShiftValidation,
    validate,
    masterShiftController.update
  );

  routes.delete(
    '/:id',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.resource('master_shift'),
    masterShiftController.destroy
  );

  return routes;
};
