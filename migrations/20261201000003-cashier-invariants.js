'use strict';
// PostgreSQL: preserve historical rows; duplicates cause migration to fail for explicit reconciliation.
module.exports = {
  async up(q, S) {
    await q.sequelize.transaction(async transaction => {
      const sql = statement => q.sequelize.query(statement, { transaction });
      await q.addColumn('transactions', 'settled_at', { type: S.DATE, allowNull: true }, { transaction });
      await q.addColumn('transactions', 'order_snapshot', { type: S.JSONB, allowNull: true }, { transaction });
      await sql('CREATE UNIQUE INDEX receipts_transaction_unique ON receipts (transaction_id)');
      await sql('CREATE UNIQUE INDEX transaction_summaries_period_unique ON transaction_summaries (merchant_id, start_date, end_date)');
      await sql('CREATE UNIQUE INDEX transaction_summary_payments_method_unique ON transaction_summary_payments (transaction_summary_id, payment_method)');
      await sql("CREATE INDEX transactions_settlement_recap_idx ON transactions (merchant_id, settled_at) WHERE status_payment = 'settlement'");
      await sql("ALTER TABLE transactions ADD CONSTRAINT transactions_snapshot_money_valid CHECK (order_snapshot IS NULL OR (subtotal IS NOT NULL AND total_tax IS NOT NULL AND total_discount IS NOT NULL AND total IS NOT NULL AND subtotal >= 0 AND total_tax >= 0 AND total_discount BETWEEN 0 AND subtotal AND total::bigint = subtotal::bigint + total_tax - total_discount AND payment_amount IS NOT NULL AND payment_amount >= 0 AND return_amount IS NOT NULL AND return_amount >= 0 AND ((status_payment = 'settlement' AND settled_at IS NOT NULL AND payment_type <> 'cod' AND payment_amount::bigint - return_amount = total) OR (status_payment <> 'settlement' AND settled_at IS NULL AND payment_amount = 0 AND return_amount = 0))))");
    });
  },
  async down(q) {
    await q.sequelize.transaction(async transaction => {
      const sql = statement => q.sequelize.query(statement, { transaction });
      await sql('ALTER TABLE transactions DROP CONSTRAINT transactions_snapshot_money_valid');
      for (const name of ['receipts_transaction_unique', 'transaction_summaries_period_unique', 'transaction_summary_payments_method_unique', 'transactions_settlement_recap_idx']) await sql(`DROP INDEX ${name}`);
      await q.removeColumn('transactions', 'order_snapshot', { transaction });
      await q.removeColumn('transactions', 'settled_at', { transaction });
    });
  },
};
