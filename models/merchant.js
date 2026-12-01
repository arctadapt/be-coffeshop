'use strict';
const {
  Model
} = require('sequelize');
const { v4: uuidv4 } = require('uuid');

module.exports = (sequelize, DataTypes) => {
  class merchant extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      merchant.belongsToMany(models.user, {
        through: models.merchant_user,
        as: 'users',
        foreignKey: 'merchant_id',
        otherKey: 'user_id'
      });
    }
  }
  merchant.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: uuidv4
    },
    merchant_name: DataTypes.STRING,
    logo: DataTypes.STRING,
    address: DataTypes.TEXT,
    phone: DataTypes.STRING,
    merchant_type: DataTypes.ENUM("Main", "Sub"),
    deletedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'merchant',
  });
  return merchant;
};