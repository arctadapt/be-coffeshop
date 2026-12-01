'use strict';
module.exports = {
  async up(q, S) {
    await q.sequelize.transaction(async transaction => {
      await q.addColumn('subscribe_exists', 'merchant_limit_snapshot', { type: S.INTEGER, allowNull: true }, { transaction });
      await q.createTable('subscription_payments', {
        id: { type: S.UUID, primaryKey: true, allowNull: false },
        subscribe_exist_id: { type: S.UUID, allowNull: false, references: { model: 'subscribe_exists', key: 'id' }, onDelete: 'RESTRICT' },
        subscribe_id: { type: S.UUID, allowNull: false, references: { model: 'subscribes', key: 'id' }, onDelete: 'RESTRICT' },
        order_id: { type: S.STRING, allowNull: false, unique: true },
        gross_amount: { type: S.INTEGER, allowNull: false },
        duration_in_days: { type: S.INTEGER, allowNull: false },
        merchant_limit: { type: S.INTEGER, allowNull: false },
        status: { type: S.STRING, allowNull: false },
        payment_type: S.STRING, snap_token: S.STRING, redirect_url: S.TEXT, applied_at: S.DATE,
        createdAt: { type: S.DATE, allowNull: false }, updatedAt: { type: S.DATE, allowNull: false },
      }, { transaction });
      const sql = statement => q.sequelize.query(statement, { transaction });
      await sql("CREATE UNIQUE INDEX subscription_payment_open_unique ON subscription_payments (subscribe_exist_id) WHERE status IN ('creating','unknown','pending')");
      await sql("ALTER TABLE subscription_payments ADD CONSTRAINT subscription_payment_values_valid CHECK (gross_amount > 0 AND duration_in_days > 0 AND merchant_limit > 0 AND status IN ('creating','unknown','pending','review','capture','settlement','deny','cancel','expire','failure'))");
      await sql('ALTER TABLE subscribe_exists ADD CONSTRAINT subscription_snapshot_limit_valid CHECK (merchant_limit_snapshot IS NULL OR merchant_limit_snapshot > 0)');
    });
  },
  async down(q) {
    await q.sequelize.transaction(async transaction => {
      await q.dropTable('subscription_payments', { transaction });
      await q.removeColumn('subscribe_exists', 'merchant_limit_snapshot', { transaction });
    });
  },
};
