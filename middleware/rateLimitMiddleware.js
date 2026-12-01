const { createHmac } = require('crypto');
const { sequelize } = require('../models');
const { QueryTypes } = require('sequelize');
const digest = value => createHmac('sha256', process.env.JWT_REFRESH_SECRET).update(value).digest('hex');
const increment = async (key, windowSeconds) => {
  const rows = await sequelize.query(`INSERT INTO request_rate_limits (key, hits, expires_at)
    VALUES (:key, 1, NOW() + (:seconds * INTERVAL '1 second'))
    ON CONFLICT (key) DO UPDATE SET
      hits = CASE WHEN request_rate_limits.expires_at <= NOW() THEN 1 ELSE LEAST(request_rate_limits.hits, 2147483646) + 1 END,
      expires_at = CASE WHEN request_rate_limits.expires_at <= NOW() THEN EXCLUDED.expires_at ELSE request_rate_limits.expires_at END
    RETURNING hits, expires_at`, { replacements: { key, seconds: windowSeconds }, type: QueryTypes.SELECT });
  return rows[0];
};
function rateLimit({ name, max, windowSeconds, identity = req => req.ip, store = increment }) {
  return async (req, res, next) => {
    try {
      const key = digest(`${name}:${String(identity(req) || 'unknown')}`);
      const row = await store(key, windowSeconds);
      res.set('RateLimit-Limit', String(max));
      res.set('RateLimit-Remaining', String(Math.max(0, max - row.hits)));
      if (row.hits > max) {
        res.set('Retry-After', String(Math.max(1, Math.ceil((new Date(row.expires_at) - Date.now()) / 1000))));
        return next({ status: 429 });
      }
      next();
    } catch (error) { next(error); }
  };
}
const apiLimiter = rateLimit({ name: 'api', max: 300, windowSeconds: 60 });
const loginLimiter = rateLimit({ name: 'login', max: 10, windowSeconds: 900 });
const loginAccountLimiter = rateLimit({ name: 'login-account', max: 10, windowSeconds: 900, identity: req => typeof req.body?.userName === 'string' ? req.body.userName.trim().toLowerCase() : req.ip });
const recoveryAccountLimiter = rateLimit({ name: 'recovery-account', max: 5, windowSeconds: 3600, identity: req => typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : req.ip });
const registerLimiter = rateLimit({ name: 'register', max: 5, windowSeconds: 3600 });
const refreshLimiter = rateLimit({ name: 'refresh', max: 60, windowSeconds: 900 });
const recoveryLimiter = rateLimit({ name: 'recovery', max: 10, windowSeconds: 900 });
const otpLimiter = rateLimit({ name: 'otp', max: 8, windowSeconds: 3600, identity: req => req.params.token });
const subscriptionLimiter = rateLimit({ name: 'subscription', max: 12, windowSeconds: 900, identity: req => req.user?.id || req.ip });
module.exports = { subscriptionLimiter, rateLimit, apiLimiter, loginLimiter, loginAccountLimiter, recoveryAccountLimiter, registerLimiter, refreshLimiter, recoveryLimiter, otpLimiter };
