'use strict';
// One immutable branch closing per business date. No production activation.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   for(const sql of [
    `CREATE TABLE pos_daily_closing_intents (
      merchant_id uuid NOT NULL REFERENCES merchants(id), business_date date NOT NULL,
      shift_id uuid NOT NULL UNIQUE, initiated_by uuid NOT NULL REFERENCES users(id),
      initiated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(merchant_id,business_date),
      FOREIGN KEY(merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id)
    )`,
    `CREATE TABLE pos_daily_closings (
      id uuid PRIMARY KEY, merchant_id uuid NOT NULL REFERENCES merchants(id),
      business_date date NOT NULL, finalized_by uuid NOT NULL REFERENCES users(id),
      reason varchar(500) NOT NULL CHECK(length(trim(reason))>0),
      snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
      finalized_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(merchant_id,business_date),
      FOREIGN KEY(merchant_id,business_date) REFERENCES pos_daily_closing_intents(merchant_id,business_date)
    )`,
    'CREATE INDEX pos_daily_closings_branch_date ON pos_daily_closings(merchant_id,business_date DESC)'
   ])await queryInterface.sequelize.query(sql,{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
