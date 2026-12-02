const sensitive = /^(password|passwordhash|password_hash|password_fingerprint|password_confirmation|passwordconfirmation|newpassword|oldpassword|otp|reset_token|resettoken|refreshtoken|refresh_token|access_token|authorization|cookie|signature_key|pin_hash|pin_lookup_hash|credential_hash)$/i;
function publicData(value) {
  if (value instanceof Date || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(publicData);
  const plain = typeof value.toJSON === 'function' ? value.toJSON() : value;
  return Object.fromEntries(Object.entries(plain).filter(([key]) => !sensitive.test(key)).map(([key, val]) => [key, publicData(val)]));
}
const publicMessage = status => ({
  400: 'Invalid request', 401: 'Authentication required or session expired',
  403: 'Access denied', 404: 'Resource not found', 409: 'Data conflict',
  413: 'Request too large', 422: 'Validation error', 429: 'Too many requests', 503: 'Service unavailable',
})[status] || (status >= 500 ? 'Internal server error' : 'Request rejected');
function publicErrors(errors = []) {
  if (!Array.isArray(errors)) return [];
  return errors.filter(e => e && typeof e === 'object').map(e => ({ msg: 'Invalid field', ...(typeof e.path === 'string' && /^[\w.\[\]-]+$/.test(e.path) ? { path: e.path } : {}), ...( ['body', 'params', 'query', 'headers', 'cookies'].includes(e.location) ? { location: e.location } : {}) }));
}
module.exports = { publicData, publicErrors, publicMessage };
