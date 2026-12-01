const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
const SESSION_SECONDS = 86400;
const RESET_TOKEN_PURPOSE = 'password_reset';
const buildTokenPayload = (userData, { merchants } = {}) => ({
  id: userData.id, email: userData.email, firstName: userData.firstName, lastName: userData.lastName,
  userName: userData.userName, role: userData.roles?.[0]?.role_name,
  merchant: merchants ?? userData.merchants ?? [], shifts: userData.shifts ?? [],
});
const signAccessToken = (payload, sid) => jwt.sign({ data: payload, sid, purpose: 'access' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '12h' });
const signRefreshToken = (payload, sid) => jwt.sign({ data: { id: payload.id }, sid, purpose: 'refresh' }, process.env.JWT_REFRESH_SECRET, { algorithm: 'HS256', expiresIn: SESSION_SECONDS });
const verifySessionToken = (token, purpose, options = {}) => {
  const decoded = jwt.verify(token, purpose === 'refresh' ? process.env.JWT_REFRESH_SECRET : process.env.JWT_SECRET, { ...options, algorithms: ['HS256'] });
  if (decoded.purpose !== purpose || !decoded.sid || !decoded.data?.id) throw new Error('Invalid session token');
  return decoded;
};
const bearerToken = (header) => /^Bearer\s+(\S+)$/i.exec(header || '')?.[1];
const signResetToken = (account) => jwt.sign({ data: { id: account.id }, purpose: RESET_TOKEN_PURPOSE, nonce: randomUUID() }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
const verifyResetToken = (token) => {
  const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  if (decoded.purpose !== RESET_TOKEN_PURPOSE || !decoded.data?.id) throw new Error('Invalid token purpose');
  return decoded;
};
const clearCookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'Strict', path: '/' });
const refreshCookieOptions = () => ({ ...clearCookieOptions(), maxAge: SESSION_SECONDS * 1000 });
module.exports = { RESET_TOKEN_PURPOSE, SESSION_SECONDS, buildTokenPayload, signAccessToken, signRefreshToken, signResetToken, verifyResetToken, verifySessionToken, bearerToken, refreshCookieOptions, clearCookieOptions };
