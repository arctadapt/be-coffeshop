const { integrationEnabled } = require('./integrationAvailability');

const REQUIRED = [
  'DB_USER',
  'DB_PASS',
  'DB_NAME',
  'DB_HOST',
  'DB_PORT',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
];

const MAIL_REQUIRED = ['MAIL_FROM_ADDRESS', 'MAIL_FROM_NAME', 'RESET_PASSWORD_URL'];
const MIDTRANS_REQUIRED = ['MIDTRANS_SERVER_KEY', 'MIDTRANS_CLIENT_KEY'];

const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER_PATTERN = /^fill_with_/i;

const validateEnv = (env = process.env) => {
  const isProduction = env.NODE_ENV === 'production';
  const required = isProduction
    ? [...REQUIRED, ...(integrationEnabled('mail', env) ? [...MAIL_REQUIRED, ...(env.MAIL_MAILER === 'resend' ? ['RESEND_API_KEY'] : ['MAIL_HOST', 'MAIL_PORT', 'MAIL_USERNAME', 'MAIL_PASSWORD'])] : []), ...(integrationEnabled('midtrans', env) ? MIDTRANS_REQUIRED : [])]
    : REQUIRED;

  const errors = required
    .filter((key) => !env[key] || !String(env[key]).trim())
    .map((key) => `${key} is required`);

  for (const key of ['MAIL_ENABLED', 'MIDTRANS_ENABLED']) {
    if (env[key] !== undefined && !['true', 'false'].includes(env[key])) errors.push(`${key} must be true or false`);
  }

  ['JWT_SECRET', 'JWT_REFRESH_SECRET'].forEach((key) => {
    const value = env[key];
    if (!value) return;
    if (PLACEHOLDER_PATTERN.test(value)) {
      errors.push(`${key} still uses the placeholder value`);
    }
    if (isProduction && value.length < MIN_SECRET_LENGTH) {
      errors.push(`${key} must be at least ${MIN_SECRET_LENGTH} characters`);
    }
  });

  if (
    env.JWT_SECRET &&
    env.JWT_REFRESH_SECRET &&
    env.JWT_SECRET === env.JWT_REFRESH_SECRET
  ) {
    errors.push('JWT_SECRET and JWT_REFRESH_SECRET must be different');
  }

  for (const key of ['PORT', 'DB_PORT', 'MAIL_PORT']) {
    if (env[key] && (!/^\d+$/.test(String(env[key])) || Number(env[key]) < 1 || Number(env[key]) > 65535)) errors.push(`${key} must be a valid port`);
  }
  if (env.TRUST_PROXY && !/^[0-9]+$/.test(env.TRUST_PROXY)) errors.push('TRUST_PROXY must be a nonnegative hop count');
  if (env.MAIL_MAILER && !['smtp','resend'].includes(env.MAIL_MAILER)) errors.push('MAIL_MAILER must be smtp or resend');
  if (env.MAIL_FROM_ADDRESS && !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(env.MAIL_FROM_ADDRESS)) errors.push('MAIL_FROM_ADDRESS must be a valid email');
  if (env.MIDTRANS_ENV && !['sandbox', 'production'].includes(env.MIDTRANS_ENV)) errors.push('MIDTRANS_ENV must be sandbox or production');
  if (env.RESET_PASSWORD_URL) {
    try {
      const url = new URL(env.RESET_PASSWORD_URL);
      if (!['https:', 'http:'].includes(url.protocol) || (isProduction && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) throw new Error();
    } catch { errors.push('RESET_PASSWORD_URL must be an absolute URL without credentials, query or fragment (HTTPS in production)'); }
  }
  if (env.IMAGE_STORAGE_DRIVER && !['local', 'blob'].includes(env.IMAGE_STORAGE_DRIVER)) errors.push('IMAGE_STORAGE_DRIVER must be local or blob');
  if (env.IMAGE_STORAGE_DRIVER === 'blob' && !env.BLOB_READ_WRITE_TOKEN) errors.push('BLOB_READ_WRITE_TOKEN is required for blob storage');
  if (env.DB_SSL && !['true', 'false'].includes(env.DB_SSL)) errors.push('DB_SSL must be true or false');
  if (env.VERCEL && env.DB_SSL !== 'true') errors.push('Vercel requires verified database TLS (DB_SSL=true)');
  if (env.VERCEL && env.IMAGE_STORAGE_DRIVER !== 'blob') errors.push('Vercel requires blob image storage');
  if (env.PUBLIC_API_ORIGIN || isProduction || env.IMAGE_STORAGE_DRIVER === 'blob') {
    try {
      const url = new URL(env.PUBLIC_API_ORIGIN);
      if (!['https:', 'http:'].includes(url.protocol) || (isProduction && url.protocol !== 'https:') || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    } catch { errors.push('PUBLIC_API_ORIGIN must be an absolute origin (HTTPS in production)'); }
  }
  if (env.PUBLIC_MENU_MERCHANT_IDS && env.PUBLIC_MENU_MERCHANT_IDS.split(',').map(v => v.trim()).some(v => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))) errors.push('PUBLIC_MENU_MERCHANT_IDS must be a comma-separated UUID list');
  if (errors.length) {
    throw new Error(`Invalid environment configuration:\n- ${errors.join('\n- ')}`);
  }

  return true;
};

module.exports = { validateEnv };
