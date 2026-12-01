'use strict';
const { Model } = require('sequelize');
const { v4: uuidv4 } = require('uuid');

module.exports = (sequelize, DataTypes) => {
  class product extends Model {
    static associate(models) {
      product.belongsTo(models.category, {
        foreignKey: "category_id",
        as: "category",
      }),
      product.hasMany(models.addon, {
        foreignKey: "product_id",
        as: "addons",
      });
    }
  }

  product.init({
    id: {
      type: DataTypes.UUID,
      allowNull: false,
      primaryKey: true,
      defaultValue: uuidv4
    },
    category_id: {
      type: DataTypes.UUID,
      allowNull: false
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false
    },
    price: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    desc: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    recipe: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    deletedAt: DataTypes.DATE,
    image_path: {
      type: DataTypes.STRING,
      allowNull: true
    }
  }, {
    sequelize,
    modelName: 'product',
    tableName: 'products',
  });

  return product;
};
