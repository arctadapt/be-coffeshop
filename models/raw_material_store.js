'use strict';
const {
  Model
} = require('sequelize');
const { v4: uuidv4 } = require('uuid');
module.exports = (sequelize, DataTypes) => {
  class raw_material_store extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      raw_material_store.belongsTo(models.master_raw_material, {
        as: 'raw_material',
        foreignKey: 'master_raw_material_id',
      });
    }
  }
  raw_material_store.init({
    id: {
      type: DataTypes.UUID,
      defaultValue: uuidv4,
      primaryKey: true,
      allowNull: false
    },
    master_raw_material_id: {
      type: DataTypes.UUID,
      allowNull: false, 
      references: {
        model: 'master_raw_material',
        key: 'id'
      },
    },
    stock: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    minimum_stock: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    stock_status: {
      type: DataTypes.ENUM('empty', 'restock', 'safe'),
      allowNull: false,
      defaultValue: 'empty'
    },
    deletedAt: {
      allowNull: true,
      type: DataTypes.DATE
    },
  }, {
    sequelize,
    modelName: 'raw_material_store',
  });
  return raw_material_store;
};