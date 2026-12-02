'use strict';
// A reserved gateway order is not a receipt. Only verified settlement creates a ledger entry.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   for(const sql of [
    'ALTER TABLE pos_payments DROP CONSTRAINT pos_payments_mode_check',
    "ALTER TABLE pos_payments ADD CONSTRAINT pos_payments_mode_check CHECK(mode IN ('manual_qa','gateway_sandbox'))",
    "ALTER TABLE pos_payments ADD CONSTRAINT pos_gateway_qris_only CHECK(mode<>'gateway_sandbox' OR (method='qris' AND tendered=amount AND change_amount=0 AND reference IS NOT NULL))",
    `CREATE TABLE pos_qris_attempts (
      id uuid PRIMARY KEY, merchant_id uuid NOT NULL, order_id uuid NOT NULL, shift_id uuid NOT NULL,
      cashier_user_id uuid NOT NULL REFERENCES users(id), actor_id uuid NOT NULL REFERENCES users(id),
      order_revision integer NOT NULL CHECK(order_revision>=1),
      amount bigint NOT NULL CHECK(amount BETWEEN 1 AND 2147483647),
      gateway_order_id varchar(50) NOT NULL UNIQUE,
      gateway_transaction_id varchar(120) UNIQUE,
      status text NOT NULL DEFAULT 'creating' CHECK(status IN ('creating','unknown','pending','failed','review','settled')),
      qr_url text, payment_id uuid UNIQUE REFERENCES pos_payments(id),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY(merchant_id,order_id) REFERENCES pos_order_drafts(merchant_id,id),
      FOREIGN KEY(merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id),
      CHECK(status<>'settled' OR (payment_id IS NOT NULL AND gateway_transaction_id IS NOT NULL))
    )`,
    "CREATE UNIQUE INDEX pos_qris_unresolved_order ON pos_qris_attempts(merchant_id,order_id) WHERE status<>'settled'",
    "CREATE INDEX pos_qris_shift ON pos_qris_attempts(merchant_id,shift_id,status)"
   ])await queryInterface.sequelize.query(sql,{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
