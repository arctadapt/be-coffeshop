const limits = require('../middleware/rateLimitMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const { upload } = require('../middleware/upload');
const authController = require('../controllers/authController');
const {
  loginValidation,
  registerValidation,
  forgotPasswordValidation,
  verifyOtpValidation,
  resetPasswordValidation,
  updateSelectionSubscribeValidation,
} = require('../validation/authValidation');

module.exports = (express) => {
  const routes = express.Router();
  routes.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  routes.post(
    '/register',
    limits.registerLimiter,
    upload.single('logo'),
    registerValidation,
    authController.register
  );
  routes.post('/login', limits.loginLimiter, limits.loginAccountLimiter, loginValidation, authController.login);
  routes.post('/refresh', limits.refreshLimiter, authController.refreshToken);
  routes.get('/me', authenticateJWT, authController.profile);
  routes.delete('/logout', authenticateJWT, authController.logout);
  routes.post(
    '/forgot-password',
    limits.recoveryLimiter,
    limits.recoveryAccountLimiter,
    forgotPasswordValidation,
    authController.forgotPassword
  );
  routes.get('/validate-token/:token', limits.recoveryLimiter, authController.validateToken);
  routes.post(
    '/check-token-pin/:token',
    limits.recoveryLimiter,
    limits.otpLimiter,
    verifyOtpValidation,
    authController.checkTokenAndPin
  );
  routes.post(
    '/reset-password/:token',
    limits.recoveryLimiter,
    limits.otpLimiter,
    resetPasswordValidation,
    authController.resetPassword
  );
  routes.post('/midtrans/callback', authController.midtransCallback);
  routes.put(
    '/update-subscribe',
    authenticateJWT,
    authorize(['Owner']),
    limits.subscriptionLimiter,
    updateSelectionSubscribeValidation,
    authController.updateSelectionSubscribe
  )
  routes.get('/subscription-payment', authenticateJWT, authorize(['Owner']), authController.listSubscriptionPayments);
  routes.post('/subscription-payment/:orderId/reconcile', authenticateJWT, authorize(['Owner']), limits.subscriptionLimiter, authController.reconcileSubscription);
  routes.get(
    '/refresh-profile',
    limits.refreshLimiter,
    authenticateJWT,
    authorize(['Owner']),
    authController.refreshProfile
  )

  return routes;
};
