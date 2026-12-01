'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class change_subscribe extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
    }
  }
  change_subscribe.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    subscribe_exist_id: DataTypes.UUID,
    start_date: DataTypes.DATE,
    end_date: DataTypes.DATE,
    order_id: DataTypes.STRING,
    payment_type: DataTypes.STRING,
    transaction_status: DataTypes.STRING,
    gross_amount: DataTypes.INTEGER,
    snap_token: DataTypes.STRING,
  }, {
    sequelize,
    modelName: 'change_subscribe',
  });
  return change_subscribe;
};