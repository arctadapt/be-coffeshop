'use strict';
// Manual QA payments only. An immutable entry represents net funds allocated to one order.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   for(const sql of [
    "ALTER TABLE pos_order_drafts DROP CONSTRAINT pos_order_drafts_status_check",
    "ALTER TABLE pos_order_drafts ADD CONSTRAINT pos_order_drafts_status_check CHECK(status IN ('pending','cancelled','paid'))",
    // Existing cancellation constraint is a table CHECK; replace by discovered name, never drop unrelated constraints.
    `DO $$ DECLARE c record; BEGIN
      FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='pos_order_drafts'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%cancelled_reason%' LOOP
        EXECUTE format('ALTER TABLE pos_order_drafts DROP CONSTRAINT %I',c.conname);
      END LOOP;
    END $$`,
    "ALTER TABLE pos_order_drafts ADD CONSTRAINT pos_order_drafts_cancel_reason CHECK ((status IN ('pending','paid') AND cancelled_reason IS NULL) OR (status='cancelled' AND length(trim(coalesce(cancelled_reason,'')))>0))",
    "ALTER TABLE pos_order_drafts ADD COLUMN paid_at timestamptz",
    "ALTER TABLE pos_order_drafts ADD CONSTRAINT pos_order_drafts_paid_at CHECK ((status='paid')=(paid_at IS NOT NULL))",
    "ALTER TABLE pos_order_drafts ADD CONSTRAINT pos_order_drafts_merchant_id_unique UNIQUE(merchant_id,id)",
    `CREATE TABLE pos_payments (
      id uuid PRIMARY KEY,
      merchant_id uuid NOT NULL,
      order_id uuid NOT NULL,
      shift_id uuid NOT NULL,
      cashier_user_id uuid NOT NULL REFERENCES users(id),
      method text NOT NULL CHECK(method IN ('cash','qris','debit','credit','transfer')),
      mode text NOT NULL DEFAULT 'manual_qa' CHECK(mode='manual_qa'),
      amount bigint NOT NULL CHECK(amount BETWEEN 1 AND 2147483647),
      tendered bigint NOT NULL CHECK(tendered BETWEEN 1 AND 2147483647),
      change_amount bigint NOT NULL CHECK(change_amount>=0 AND change_amount=tendered-amount),
      reference varchar(120),
      order_revision integer NOT NULL CHECK(order_revision>=1),
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY(merchant_id,order_id) REFERENCES pos_order_drafts(merchant_id,id),
      FOREIGN KEY(merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id),
      CHECK((method='cash' AND reference IS NULL) OR (method<>'cash' AND change_amount=0 AND length(trim(coalesce(reference,'')))>0))
    )`,
    "CREATE INDEX pos_payments_order ON pos_payments(merchant_id,order_id,created_at,id)",
    "CREATE INDEX pos_payments_shift ON pos_payments(merchant_id,shift_id,method)",
    "CREATE UNIQUE INDEX pos_payments_manual_reference ON pos_payments(merchant_id,method,reference) WHERE reference IS NOT NULL"
   ])await queryInterface.sequelize.query(sql,{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
