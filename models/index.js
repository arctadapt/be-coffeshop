'use strict';

const Sequelize = require('sequelize');
const pg = require('pg');
const config = require('../config/database');

// Static dependencies allow serverless bundlers to trace every model and the dialect.
const modelFactories = [
  require('./addon'),
  require('./auth_session'),
  require('./category'),
  require('./change_subscribe'),
  require('./discount'),
  require('./master_raw_material'),
  require('./master_shift'),
  require('./merchant'),
  require('./merchant_user'),
  require('./product'),
  require('./purchase_merchant'),
  require('./purchase_merchant_item'),
  require('./purchase_warehouse'),
  require('./purchase_warehouse_item'),
  require('./raw_material_store'),
  require('./raw_material_store_history'),
  require('./raw_material_warehouse'),
  require('./raw_material_warehouse_history'),
  require('./receipt'),
  require('./role'),
  require('./role_user'),
  require('./shift_schedule'),
  require('./subscribe'),
  require('./subscribe_exist'),
  require('./subscription_payment'),
  require('./tax'),
  require('./transaction'),
  require('./transaction_discount'),
  require('./transaction_product'),
  require('./transaction_product_addon'),
  require('./transaction_summary'),
  require('./transaction_summary_payment'),
  require('./transaction_tax'),
  require('./user'),
  require('./user_detail'),
  require('./user_password_reset'),
  require('./user_subscribe_exist'),
];
const env = process.env.NODE_ENV || 'development';
const settings = { ...config[env], dialectModule: pg };
const sequelize = settings.use_env_variable
  ? new Sequelize(process.env[settings.use_env_variable], settings)
  : new Sequelize(settings.database, settings.username, settings.password, settings);
const db = {};
for (const factory of modelFactories) {
  const model = factory(sequelize, Sequelize.DataTypes);
  db[model.name] = model;
}
for (const model of Object.values(db)) {
  if (model.associate) model.associate(db);
}

db.sequelize = sequelize;
db.Sequelize = Sequelize;
module.exports = db;
