'use strict';
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   for(const sql of [
    'ALTER TABLE pos_shifts ADD COLUMN closing_expected jsonb',
    'ALTER TABLE pos_shifts ADD COLUMN closing_started_at timestamptz',
    `CREATE TABLE pos_simulated_payment_entries (
     id uuid PRIMARY KEY, merchant_id uuid NOT NULL, shift_id uuid NOT NULL,
     method text NOT NULL CHECK(method IN ('cash','qris','debit','credit','transfer')),
     kind text NOT NULL CHECK(kind IN ('receipt','refund')),
     amount bigint NOT NULL CHECK(amount BETWEEN 1 AND 2147483647),
     created_at timestamptz NOT NULL DEFAULT now(),
     FOREIGN KEY(merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id)
    )`,
    'CREATE INDEX pos_simulated_payment_shift ON pos_simulated_payment_entries(merchant_id,shift_id)',
    `CREATE TABLE pos_manager_pins (
     merchant_id uuid NOT NULL REFERENCES merchants(id), user_id uuid NOT NULL REFERENCES users(id),
     pin_hash text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY(merchant_id,user_id)
    )`
   ])await queryInterface.sequelize.query(sql,{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
