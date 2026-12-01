'use strict';
const {
  Model
} = require('sequelize');
const { v4: uuidv4 } = require('uuid');
module.exports = (sequelize, DataTypes) => {
  class master_raw_material extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      master_raw_material.belongsTo(models.merchant, {
        as: 'merchants',
        foreignKey: 'merchant_id',
      })
      master_raw_material.hasOne(models.raw_material_store, {
        as: 'store_material',
        foreignKey: 'master_raw_material_id',
      })
      master_raw_material.hasOne(models.raw_material_warehouse, {
        as: 'warehouse_material',
        foreignKey: 'master_raw_material_id',
      })
    }
  }
  master_raw_material.init({
    id: {
      type: DataTypes.UUID,
      defaultValue: uuidv4,
      primaryKey: true,
      allowNull: false,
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
      type: DataTypes.STRING,
      allowNull: false,
    },
    unit: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    deletedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  }, {
    sequelize,
    modelName: 'master_raw_material',
  });
  return master_raw_material;
};