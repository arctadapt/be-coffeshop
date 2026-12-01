const FLAGS = { mail: 'MAIL_ENABLED', midtrans: 'MIDTRANS_ENABLED' };
function integrationEnabled(name, env = process.env) {
  if (!Object.hasOwn(FLAGS, name)) throw new Error('Unknown integration');
  return env[FLAGS[name]] !== 'false';
}
function assertIntegrationEnabled(name, env = process.env) {
  if (!integrationEnabled(name, env)) throw Object.assign(new Error('Integration unavailable'), { status: 503 });
}
function requireIntegration(name) {
  return (req, res, next) => {
    try { assertIntegrationEnabled(name); next(); }
    catch (error) { next(error); }
  };
}
module.exports = { integrationEnabled, assertIntegrationEnabled, requireIntegration };
