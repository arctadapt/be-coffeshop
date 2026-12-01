'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class receipt extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      receipt.belongsTo(models.user, {
        as: 'user',
        foreignKey: 'user_id',
      })
    }
  }
  receipt.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    order_id: DataTypes.STRING,
    transaction_id: DataTypes.UUID,
    user_id: DataTypes.UUID,
    customer_name: DataTypes.STRING,
    order_type: DataTypes.STRING
  }, {
    sequelize,
    modelName: 'receipt',
  });
  return receipt;
};