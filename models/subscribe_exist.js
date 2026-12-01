'use strict';
const {
  Model
} = require('sequelize');
const { v4: uuidv4 } = require('uuid');

module.exports = (sequelize, DataTypes) => {
  class subscribe_exist extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      subscribe_exist.belongsTo(models.subscribe, {
        as: "subscribe",
        foreignKey: "subscribe_id",
      });
    }
  }
  subscribe_exist.init(
    {
      id: {
        allowNull: false,
        primaryKey: true,
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4
      },
      subscribe_id: DataTypes.UUID,
      start_date: DataTypes.DATE,
      end_date: DataTypes.DATE,
      order_id: DataTypes.STRING, 
      payment_type: DataTypes.STRING,
      transaction_status: DataTypes.STRING,
      gross_amount: DataTypes.INTEGER,
      merchant_limit_snapshot: DataTypes.INTEGER,
      snap_token: DataTypes.STRING, 
    },
    {
      sequelize,
      modelName: 'subscribe_exist',
    }
  );
  return subscribe_exist;
};