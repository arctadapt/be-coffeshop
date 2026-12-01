'use strict';
const {
  Model
} = require('sequelize');
const { v4: uuidv4 } = require('uuid');
module.exports = (sequelize, DataTypes) => {
  class discount extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      discount.belongsTo(models.merchant, {
        as: 'merchant',
        foreignKey: 'merchant_id',
      });
      discount.belongsTo(models.user, {
        as: 'user',
        foreignKey: 'created_by',
      });
    }
  }
  discount.init({
    id: {
      type: DataTypes.UUID,
      defaultValue: uuidv4,
      primaryKey: true,
      allowNull: false
    },
    merchant_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: 'merchants',
        key: 'id'
      }
    },
    name: {
      type:DataTypes.STRING,
      allowNull: false
    },
    percentage: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    desc: {
      type: DataTypes.TEXT,
    },
    start_date: { 
      type: DataTypes.DATE, 
      allowNull: false
     },
    end_date: { 
      type: DataTypes.DATE,
      allowNull: false 
    },
    created_by: { 
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: 'users',
        key: 'id'
      }
    },
    deletedAt: {
      type: DataTypes.DATE }
  }, {
    sequelize,
    modelName: 'discount',
  });
  return discount;
};