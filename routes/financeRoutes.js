const tenant = require('../middleware/tenantMiddleware');
const { authorize, authenticateJWT } = require('../middleware/authMiddleware');
const financeController = require('../controllers/financeController');


module.exports = (express) => {
  const routes = express.Router();

  routes.get(
    '/',
    authenticateJWT,
    authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
    tenant.merchantHeader,
    financeController.index
  );

  return routes;
};
