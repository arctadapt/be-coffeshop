'use strict';
const { raw } = require('body-parser');
const {
  Model
} = require('sequelize');
const { v4: uuidv4 } = require('uuid');
module.exports = (sequelize, DataTypes) => {
  class raw_material_warehouse_history extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      raw_material_warehouse_history.belongsTo(models.master_raw_material, {
        as: 'raw_material',
        foreignKey: 'raw_material_id',
      });
      raw_material_warehouse_history.belongsTo(models.user, {
        as: 'user',
        foreignKey: 'user_id',
      })
    }
  }
  raw_material_warehouse_history.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    raw_material_id: DataTypes.UUID,
    type: DataTypes.ENUM('in', 'out'),
    qty: DataTypes.INTEGER,
    note: DataTypes.STRING,
    user_id: DataTypes.UUID,
    deletedAt: DataTypes.DATE
  }, {
    sequelize,
    modelName: 'raw_material_warehouse_history',
  });
  return raw_material_warehouse_history;
};