const bcrypt = require('bcryptjs');
const {
  user,
  role,
  role_user,
  merchant,
  merchant_user,
  subscribe: subscriptionPlan,
  subscribe_exist,
  user_subscribe_exist,
  user_password_reset,
  auth_session,
} = require('../models');
const { dbTransaction } = require('../utils/db');
const { validationResult } = require('express-validator');
const { generateOTP } = require('../utils/generateOtp');
const { sendResetPasswordEmail } = require('../utils/sendResetPasswordEmail');
const { Op } = require('sequelize');
const { isValidSignature } = require('../utils/midtrans');
const { createCheckout, processNotification, reconcileCheckout, listCheckouts } = require('../utils/subscriptionPayment');
const { withMasterImage } = require('../utils/masterImage');
const {
  buildTokenPayload,
  signAccessToken,
  signRefreshToken,
  signResetToken,
  verifyResetToken,
  refreshCookieOptions,
  clearCookieOptions,
  verifySessionToken,
  bearerToken,
} = require('../utils/authToken');
const {
  createSession,
  restoreSession,
  revokeSession,
} = require('../utils/authSession');

const { hashResetToken, hashOtp, verifyOtp } = require('../utils/resetOtp');
let self = {};

self.register = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors?.isEmpty()) return next({ status: 422, errors: errors.array() });

  const {
    firstName,
    lastName,
    email,
    userName,
    password,
    merchant_name,
    address,
    phone,
  } = req.body;

  const subscribe = req.subscribe;

  try {
    const hashedPassword = await bcrypt.hash(password, 10);

    const ownerRole = await role.findOne({ where: { role_name: 'Owner' } });
    if (!ownerRole)
      return next({ status: 500, message: 'Owner role is not configured' });
    const result = await withMasterImage(req, null, filePath => dbTransaction(async (transaction) => {
      const plan = await subscriptionPlan.findOne({ where: { id: subscribe.id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
      if (!plan) throw Object.assign(new Error('Subscription not found'), { status: 404 });
      const newUser = await user.create(
        {
          firstName,
          lastName,
          email,
          userName,
          password: hashedPassword,
        },
        { transaction }
      );

      await role_user.create(
        {
          user_id: newUser.id,
          role_id: ownerRole.id,
        },
        { transaction }
      );

      const newMerchant = await merchant.create(
        {
          merchant_name,
          logo: filePath,
          address,
          phone,
          merchant_type: 'Main',
        },
        { transaction }
      );

      await merchant_user.create(
        {
          user_id: newUser.id,
          merchant_id: newMerchant.id,
        },
        { transaction }
      );

      const newSubscribeExist = await subscribe_exist.create(
        {
          subscribe_id: plan.id,
          merchant_limit_snapshot: Math.min(1, Number(plan.merchant_limit)),
          start_date: new Date(),
          end_date: new Date(Date.now() + 2592000000),
          order_id: 'TRIAL',
          transaction_status: 'trial',
          gross_amount: 0,
        },
        { transaction }
      );

      await user_subscribe_exist.create(
        {
          user_id: newUser.id,
          subscribe_exist_id: newSubscribeExist.id,
        },
        { transaction }
      );

      return newUser;
    }));

    const { password: _password, ...safeUser } = result.get({ plain: true });

    res.sendSuccess(safeUser, 'User & Merchant registered successfully', 201);
  } catch (err) {
    next(err);
  }
};

self.login = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors?.isEmpty()) return next({ status: 422, errors: errors.array() });

  try {
    const account = req.user;
    const { session, scope } = await createSession(account);
    const payload = { ...buildTokenPayload(account), ...scope };
    res.set('Cache-Control', 'no-store');
    res.cookie('refreshToken', signRefreshToken(payload, session.id), refreshCookieOptions());
    res.sendSuccess({ token: signAccessToken(payload, session.id) }, 'Login successfully');
  } catch (error) {
    next(error);
  }
};

self.updateSelectionSubscribe = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    const result = await createCheckout(req.user, req.body.subscribe_id);
    res.sendSuccess(result, 'Subscription payment prepared');
  } catch (error) { next(error); }
};

self.midtransCallback = async (req, res, next) => {
  if (!isValidSignature(req.body)) return next({ status: 403 });
  try {
    await processNotification(req.body.order_id);
    res.sendSuccess([], 'Callback processed successfully');
  } catch (error) { next(error); }
};

self.listSubscriptionPayments = async (req, res, next) => {
  try { res.sendSuccess(await listCheckouts(req.user), 'Subscription payment history'); }
  catch (error) { next(error); }
};

self.reconcileSubscription = async (req, res, next) => {
  try {
    const result = await reconcileCheckout(req.user, req.params.orderId);
    res.sendSuccess(result, 'Subscription payment status');
  } catch (error) { next(error); }
};

self.refreshToken = async (req, res, next) => {
  let decoded;
  try {
    decoded = verifySessionToken(req.cookies.refreshToken, 'refresh');
    if (req.get('Authorization')) {
      const old = verifySessionToken(bearerToken(req.get('Authorization')), 'access', { ignoreExpiration: true });
      if (old.sid !== decoded.sid || old.data.id !== decoded.data.id) throw new Error('Invalid session');
    }
  } catch { res.clearCookie('refreshToken', clearCookieOptions()); return next({ status: 401 }); }
  try {
    const { account, scope } = await restoreSession(decoded);
    const payload = { ...buildTokenPayload(account), ...scope };
    // Fixed 24-hour lifetime; no refresh rotation race between tabs.
    res.set('Cache-Control', 'no-store');
    res.sendSuccess({ token: signAccessToken(payload, decoded.sid) }, 'Token refreshed successfully');
  } catch (error) {
    if (error.status === 401) res.clearCookie('refreshToken', clearCookieOptions());
    next(error);
  }
};

self.profile = async (req, res, next) => {
  try {
    res.sendSuccess(req.user, 'Successfully get profile data!');
  } catch (error) {
    next(error);
  }
};

self.logout = async (req, res, next) => {
  try {
    await revokeSession(req.sessionId, req.user.id);
    res.clearCookie('refreshToken', clearCookieOptions());
    res.sendSuccess([], 'Logout Successfully!');
  } catch (err) {
    next(err);
  }
};

self.forgotPassword = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors?.isEmpty()) {
    return next({ status: 422, errors: errors.array() });
  }

  try {
    const account = req.user;
    const message = 'If the account exists, a reset code will be sent';
    if (!account) return res.sendSuccess([], message);
    const resetBase = process.env.RESET_PASSWORD_URL;
    if (!resetBase) throw new Error('Reset URL is not configured');
    const otp = generateOTP();
    const token = signResetToken(account);
    const stored = await dbTransaction(async transaction => {
      const active = await user.findOne({ where: { id: account.id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
      if (!active) return false;
      await user_password_reset.destroy({ where: { user_id: account.id }, transaction });
      await user_password_reset.create({ user_id: account.id, otp: hashOtp(token, otp), reset_token: hashResetToken(token), otp_expired_at: new Date(Date.now() + 60 * 60000) }, { transaction });
      return true;
    });
    if (stored) {
      try { await sendResetPasswordEmail(account.email, otp, `${resetBase.replace(/\/$/, '')}/${encodeURIComponent(token)}`); }
      catch { require('../utils').logger.error('Reset email delivery failed'); }
    }
    res.sendSuccess([], message);
  } catch (error) {
    next(error);
  }
};

self.validateToken = async (req, res, next) => {
  try {
    const { token } = req.params;

    let decoded;
    try {
      decoded = verifyResetToken(token);
    } catch (err) {
      return next({ status: 404, message: 'Token is invalid or has expired' });
    }

    const resetRecord = await user_password_reset.findOne({
      where: {
        user_id: decoded.data.id,
        reset_token: hashResetToken(token),
        otp_expired_at: { [Op.gt]: new Date() },
      },
    });

    if (!resetRecord) {
      return next({ status: 404, message: 'Token is invalid or has expired' });
    }

    return res.sendSuccess([], 'Token is valid', 200);
  } catch (error) {
    next(error);
  }
};

self.checkTokenAndPin = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors?.isEmpty()) return next({ status: 422, errors: errors.array() });
  res.sendSuccess([], 'OTP valid', 200);
};

self.resetPassword = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors?.isEmpty()) return next({ status: 422, errors: errors.array() });

  const { newPassword } = req.body;
  const existingUser = req.user;

  try {
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await dbTransaction(async transaction => {
      const active = await user.findOne({ where: { id: existingUser.id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
      if (!active) throw { status: 401 };
      const record = await user_password_reset.findOne({ where: { user_id: active.id, reset_token: hashResetToken(req.params.token), otp_expired_at: { [Op.gt]: new Date() } }, transaction, lock: transaction.LOCK.UPDATE });
      if (!record || !verifyOtp(req.params.token, req.body.otp, record.otp)) throw { status: 422 };
      await active.update({ password: hashedPassword }, { transaction });
      await user_password_reset.destroy({ where: { user_id: active.id }, transaction });
      await auth_session.destroy({ where: { user_id: active.id }, transaction });
    });
    res.clearCookie('refreshToken', clearCookieOptions());
    res.sendSuccess([], 'Password updated successfully', 200);
  } catch (error) {
    next(error);
  }
};

// Same session policy for refresh-profile and refresh; no alternative scope.
self.refreshProfile = self.refreshToken;

module.exports = self;
