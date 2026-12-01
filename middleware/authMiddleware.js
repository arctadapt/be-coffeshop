const { logger } = require('../utils');
const { buildTokenPayload, verifySessionToken, bearerToken } = require('../utils/authToken');
const { restoreSession } = require('../utils/authSession');
async function authenticateJWT(req, res, next) {
  let decoded;
  try { decoded = verifySessionToken(bearerToken(req.get('Authorization')), 'access'); }
  catch { return next({ status: 401, message: 'Invalid or expired session' }); }
  try {
    const { account, scope } = await restoreSession(decoded);
    req.sessionId = decoded.sid;
    req.user = { ...buildTokenPayload(account, { merchants: scope.merchant }), ...scope };
    next();
  } catch (error) { next(error); }
}
const authorize = roles => (req, res, next) => roles.includes(req.user?.role) ? next() : next({ status: 403, message: 'Access denied' });
function logRequest(req, res, next) {
  if (process.env.NODE_ENV !== 'test') {
    const start = Date.now();
    res.on('finish', () => logger.info('HTTP request', { method: req.method, status: res.statusCode, duration: Date.now() - start }));
  }
  next();
}
module.exports = { authenticateJWT, authorize, logRequest };
