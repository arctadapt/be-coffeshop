'use strict';
// Refunds and voids are append-only, manual QA adjustments; never delete original receipts.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   for(const sql of [
    "ALTER TABLE pos_order_drafts DROP CONSTRAINT pos_order_drafts_status_check",
    "ALTER TABLE pos_order_drafts ADD CONSTRAINT pos_order_drafts_status_check CHECK(status IN ('pending','cancelled','paid','voided'))",
    "ALTER TABLE pos_order_drafts DROP CONSTRAINT pos_order_drafts_cancel_reason",
    "ALTER TABLE pos_order_drafts ADD CONSTRAINT pos_order_drafts_cancel_reason CHECK ((status IN ('pending','paid','voided') AND cancelled_reason IS NULL) OR (status='cancelled' AND length(trim(coalesce(cancelled_reason,'')))>0))",
    "ALTER TABLE pos_order_drafts DROP CONSTRAINT pos_order_drafts_paid_at",
    "ALTER TABLE pos_order_drafts ADD CONSTRAINT pos_order_drafts_paid_at CHECK ((status='paid' AND paid_at IS NOT NULL) OR (status IN ('pending','cancelled') AND paid_at IS NULL) OR status='voided')",
    "ALTER TABLE pos_payments ADD CONSTRAINT pos_payments_refund_scope UNIQUE(merchant_id,order_id,shift_id,id)",
    `CREATE TABLE pos_refund_operations (
      id uuid PRIMARY KEY, merchant_id uuid NOT NULL, order_id uuid NOT NULL, shift_id uuid NOT NULL,
      manager_user_id uuid NOT NULL REFERENCES users(id), kind text NOT NULL CHECK(kind IN ('refund','void')),
      reason varchar(500) NOT NULL CHECK(length(trim(reason))>0), request_hash text NOT NULL,
      order_revision integer NOT NULL CHECK(order_revision>=1), created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(merchant_id,order_id,shift_id,id),
      FOREIGN KEY(merchant_id,order_id) REFERENCES pos_order_drafts(merchant_id,id),
      FOREIGN KEY(merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id)
    )`,
    `CREATE TABLE pos_refunds (
      id uuid PRIMARY KEY, merchant_id uuid NOT NULL, order_id uuid NOT NULL, shift_id uuid NOT NULL,
      operation_id uuid NOT NULL, payment_id uuid NOT NULL, method text NOT NULL CHECK(method IN ('cash','qris','debit','credit','transfer')),
      amount bigint NOT NULL CHECK(amount BETWEEN 1 AND 2147483647), reference varchar(120),
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY(merchant_id,order_id,shift_id,operation_id) REFERENCES pos_refund_operations(merchant_id,order_id,shift_id,id),
      FOREIGN KEY(merchant_id,order_id,shift_id,payment_id) REFERENCES pos_payments(merchant_id,order_id,shift_id,id),
      UNIQUE(operation_id,payment_id),
      CHECK((method='cash' AND reference IS NULL) OR (method<>'cash' AND length(trim(coalesce(reference,'')))>0))
    )`,
    "CREATE INDEX pos_refunds_shift ON pos_refunds(merchant_id,shift_id,method)",
    "CREATE INDEX pos_refunds_payment ON pos_refunds(payment_id)",
    "CREATE UNIQUE INDEX pos_refunds_reference ON pos_refunds(merchant_id,method,reference) WHERE reference IS NOT NULL"
   ])await queryInterface.sequelize.query(sql,{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
