'use strict';
const {
  Model
} = require('sequelize');
const { v4: uuidv4 } = require('uuid');

module.exports = (sequelize, DataTypes) => {
  class user extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      user.belongsToMany(models.role, {
        through: models.role_user,
        as: 'roles',
        foreignKey: 'user_id',
        otherKey: 'role_id'
      });
      user.belongsToMany(models.merchant, {
        through: models.merchant_user,
        as: 'merchants',
        foreignKey: 'user_id',
        otherKey: 'merchant_id'
      })
      user.belongsToMany(models.master_shift, {
        through: models.shift_schedule,
        as: 'shifts',
        foreignKey: 'user_id',
        otherKey: 'shift_id'
      })
      user.hasOne(models.user_detail, {
        foreignKey: 'user_id',
        as: 'details'
      })
      user.belongsToMany(models.subscribe_exist, {
        through: models.user_subscribe_exist,
        as: 'subscribe_exists',
        foreignKey: 'user_id',
        otherKey: 'subscribe_exist_id'
      })
    }
  }
  user.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: uuidv4
    },
    userName: DataTypes.STRING,
    firstName: DataTypes.STRING,
    lastName: DataTypes.STRING,
    password: DataTypes.STRING,
    email: DataTypes.STRING,
    deletedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'user',
  });
  return user;
};