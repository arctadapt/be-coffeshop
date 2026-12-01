const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { validateEnv } = require('../../utils/validateEnv');

const base = { DB_USER:'fixture', DB_PASS:'fixture', DB_NAME:'coffee', DB_HOST:'localhost', DB_PORT:'5432', JWT_SECRET:'fixture-a', JWT_REFRESH_SECRET:'fixture-b' };
test('hosted database connection requires verified TLS', () => {
  assert.throws(() => validateEnv({ ...base, VERCEL:'1' }), /DB_SSL=true/);
  assert.throws(() => validateEnv({ ...base, DB_SSL:'yes' }), /DB_SSL must/);
  assert.doesNotThrow(() => validateEnv({ ...base, DB_SSL:'false' }));
});
test('database config enables TLS certificate verification and keeps test connection isolated', () => {
  const original = Module._load;
  const prior = { DB_SSL:process.env.DB_SSL, DB_NAME_TEST:process.env.DB_NAME_TEST };
  try {
    process.env.DB_SSL = 'true'; process.env.DB_NAME_TEST = 'coffee_test';
    Module._load = function(request, parent, ...args) {
      return request === 'dotenv' ? { config() {} } : original.call(this, request, parent, ...args);
    };
    const file = require.resolve('../../config/database'); delete require.cache[file];
    const config = require(file);
    assert.deepEqual(config.production.dialectOptions.ssl, { require:true, rejectUnauthorized:true });
    assert.equal(config.production.pool.max, 3);
    assert.equal(config.test.database, 'coffee_test');
    assert.equal(config.test.dialectOptions, undefined);
  } finally {
    Module._load = original;
    for (const [key,value] of Object.entries(prior)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});
test('logger uses only console transport and info threshold on production', () => {
  const original = Module._load; const prior = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    let settings;
    const Console = class {};
    Module._load = function(request, parent, ...args) {
      return request === 'winston' ? { createLogger(value){ settings=value; return {}; }, format:{ combine(){}, timestamp(){}, json(){} }, transports:{ Console, File: class { constructor(){ assert.fail('File transport not permitted'); } } } } : original.call(this, request, parent, ...args);
    };
    const file = require.resolve('../../utils'); delete require.cache[file]; require(file);
    assert.equal(settings.level, 'info'); assert.equal(settings.transports.length, 1); assert.ok(settings.transports[0] instanceof Console);
  } finally { Module._load = original; prior === undefined ? delete process.env.NODE_ENV : process.env.NODE_ENV = prior; }
});
