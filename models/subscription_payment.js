'use strict';
const { Model } = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class SubscriptionPayment extends Model {}
  SubscriptionPayment.init({
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    subscribe_exist_id: { type: DataTypes.UUID, allowNull: false },
    subscribe_id: { type: DataTypes.UUID, allowNull: false },
    order_id: { type: DataTypes.STRING, allowNull: false, unique: true },
    gross_amount: { type: DataTypes.INTEGER, allowNull: false },
    duration_in_days: { type: DataTypes.INTEGER, allowNull: false },
    merchant_limit: { type: DataTypes.INTEGER, allowNull: false },
    status: { type: DataTypes.STRING, allowNull: false },
    payment_type: DataTypes.STRING,
    snap_token: DataTypes.STRING,
    redirect_url: DataTypes.TEXT,
    applied_at: DataTypes.DATE,
  }, { sequelize, modelName: 'subscription_payment', tableName: 'subscription_payments' });
  return SubscriptionPayment;
};
