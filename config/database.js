require('dotenv').config();

function connectionConfig(env, mode) {
  const ssl = mode !== 'test' && env.DB_SSL === 'true';
  return {
    username: env.DB_USER,
    password: env.DB_PASS,
    database: mode === 'test' ? env.DB_NAME_TEST : env.DB_NAME,
    host: env.DB_HOST,
    port: env.DB_PORT,
    dialect: 'postgres',
    logging: false,
    ...(ssl ? { dialectOptions: { ssl: { require: true, rejectUnauthorized: true } } } : {}),
    ...(mode === 'production' ? { pool: { max: 3, min: 0, idle: 10000, acquire: 30000 } } : {}),
  };
}

module.exports = {
  production: connectionConfig(process.env, 'production'),
  development: connectionConfig(process.env, 'development'),
  test: connectionConfig(process.env, 'test'),
};
