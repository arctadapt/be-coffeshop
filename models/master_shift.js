"use strict";
const { Model } = require("sequelize");
const { v4: uuidv4 } = require("uuid");

module.exports = (sequelize, DataTypes) => {
  class master_shift extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      master_shift.belongsTo(models.merchant, {
        as: 'merchant',
        foreignKey: "merchant_id",
      });
      master_shift.belongsToMany(models.user, {
        through: models.shift_schedule,
        foreignKey: "shift_id",
        otherKey: 'user_id',
        as: 'employee',
      });
    }
  }
  master_shift.init(
    {
      id: {
        allowNull: false,
        primaryKey: true,
        type: DataTypes.UUID,
        defaultValue: uuidv4,
      },
      merchant_id: DataTypes.UUID,
      shift_name: DataTypes.STRING,
      start_time: DataTypes.TIME,
      end_time: DataTypes.TIME,
      day: DataTypes.ENUM(
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday"
      ),
      unique_id: DataTypes.STRING,
      deletedAt: DataTypes.DATE,
    },
    {
      sequelize,
      modelName: "master_shift",
    }
  );
  return master_shift;
};
