const { assertIntegrationEnabled } = require('../utils/integrationAvailability');
// Resolve configuration only when needed, so offline tests require no keys.
function midtransConfig(env = process.env) {
  assertIntegrationEnabled('midtrans', env);
  const production = env.MIDTRANS_ENV === 'production';
  if (!env.MIDTRANS_SERVER_KEY || !env.MIDTRANS_SERVER_KEY.trim()) throw new Error('Midtrans is not configured');
  return {
    serverKey: env.MIDTRANS_SERVER_KEY,
    snapOrigin: production ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com',
    apiOrigin: production ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com',
  };
}
module.exports = { midtransConfig };
