'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class transaction extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      transaction.belongsToMany(models.product, {
        through: models.transaction_product,
        as: 'products',
        foreignKey: 'transaction_id',
        otherKey: 'product_id'
      }),
      transaction.belongsTo(models.merchant, {
        as: "merchant",
        foreignKey: "merchant_id"
      }),
      transaction.hasOne(models.receipt, {
        as: "receipt",
        foreignKey: "transaction_id"
      }),
      transaction.belongsToMany(models.discount, {
        through: models.transaction_discount,
        as: 'discounts',
        foreignKey: 'transaction_id',
        otherKey: 'discount_id'
      }),
      transaction.belongsToMany(models.tax, {
        through: models.transaction_tax,
        as: 'taxes',
        foreignKey: 'transaction_id',
        otherKey: 'tax_id'
      })
    }
  }
  transaction.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    merchant_id: DataTypes.UUID,
    status_payment: DataTypes.STRING,
    payment_type: DataTypes.STRING,
    payment_amount: DataTypes.INTEGER,
    return_amount: DataTypes.INTEGER,
    subtotal: DataTypes.INTEGER,
    settled_at: DataTypes.DATE,
    order_snapshot: DataTypes.JSONB,
    total_tax: DataTypes.INTEGER,
    total_discount: DataTypes.INTEGER,
    total: DataTypes.INTEGER,
    settled_at: DataTypes.DATE,
    order_snapshot: DataTypes.JSONB
  }, {
    sequelize,
    modelName: 'transaction',
  });
  return transaction;
};