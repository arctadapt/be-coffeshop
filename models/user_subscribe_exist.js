'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class user_subscribe_exist extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      user_subscribe_exist.belongsTo(models.subscribe_exist, {
        as: "subscribe_exist",
        foreignKey: "subscribe_exist_id",
      });
      user_subscribe_exist.belongsTo(models.user, {
        as: "user",
        foreignKey: "user_id",
      });
    }
  }
  user_subscribe_exist.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    user_id: DataTypes.UUID,
    subscribe_exist_id: DataTypes.UUID
  }, {
    sequelize,
    modelName: 'user_subscribe_exist',
  });
  return user_subscribe_exist;
};