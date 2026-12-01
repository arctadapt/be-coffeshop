const SENSITIVE_KEYS = [
  'password',
  'passwordconfirmation',
  'newpassword',
  'oldpassword',
  'otp',
  'token',
  'accesstoken',
  'refreshtoken',
  'resettoken',
  'snaptoken',
  'authorization',
  'cookie',
  'signaturekey',
];

const REDACTED = '[REDACTED]';

const redactSensitive = (value) => {
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (value === null || typeof value !== 'object') return value;

  return Object.entries(value).reduce((result, [key, val]) => {
    result[key] = SENSITIVE_KEYS.includes(key.toLowerCase())
      ? REDACTED
      : redactSensitive(val);
    return result;
  }, {});
};

module.exports = { redactSensitive, REDACTED };
