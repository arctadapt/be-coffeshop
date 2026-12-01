'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class transaction_summary extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      transaction_summary.hasMany(models.transaction_summary_payment, {
        foreignKey: 'transaction_summary_id',
        as: 'payments'
      });
    }
  }
  transaction_summary.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    merchant_id: DataTypes.UUID,
    start_date: DataTypes.DATE,
    end_date: DataTypes.DATE,
    total_transaction: DataTypes.INTEGER,
    total_product: DataTypes.INTEGER,
    total_income: DataTypes.INTEGER,
    total_tax: DataTypes.INTEGER,
    total_discount: DataTypes.INTEGER
  }, {
    sequelize,
    modelName: 'transaction_summary',
  });
  return transaction_summary;
};