'use strict';
module.exports={
 async up(q){await q.sequelize.transaction(async transaction=>{
  for(const sql of [
   `CREATE TABLE pos_payment_channels (
    id uuid PRIMARY KEY, merchant_id uuid NOT NULL REFERENCES merchants(id),
    method text NOT NULL CHECK(method IN ('qris','debit','credit','transfer')),
    provider varchar(80) NOT NULL CHECK(length(trim(provider))>0),
    terminal_label varchar(80) NOT NULL CHECK(length(trim(terminal_label))>0),
    active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(merchant_id,id), UNIQUE(merchant_id,method,provider,terminal_label)
   )`,
   "ALTER TABLE pos_payments ADD COLUMN channel_id uuid, ADD COLUMN channel_snapshot jsonb",
   "ALTER TABLE pos_payments ADD CONSTRAINT pos_payment_channel_scope FOREIGN KEY(merchant_id,channel_id) REFERENCES pos_payment_channels(merchant_id,id)",
   "ALTER TABLE pos_payments ADD CONSTRAINT pos_payment_channel_snapshot CHECK((channel_id IS NULL AND channel_snapshot IS NULL) OR (channel_id IS NOT NULL AND channel_snapshot IS NOT NULL AND jsonb_typeof(channel_snapshot)='object' AND method<>'cash' AND mode='manual_qa'))",
   "CREATE INDEX pos_payment_channel_shift ON pos_payments(merchant_id,shift_id,channel_id,method)"
  ])await q.sequelize.query(sql,{transaction});
 });},
 async down(){throw new Error('Use reviewed data-preserving migration');}
};