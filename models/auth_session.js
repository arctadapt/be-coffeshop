const { Model } = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class auth_session extends Model {}
  auth_session.init({
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    user_id: { type: DataTypes.UUID, allowNull: false },
    password_fingerprint: { type: DataTypes.STRING(64), allowNull: false },
    expires_at: { type: DataTypes.DATE, allowNull: false },
  }, { sequelize, modelName: 'auth_session', tableName: 'auth_sessions', timestamps: false });
  return auth_session;
};
