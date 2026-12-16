'use strict';
module.exports={
 async up(queryInterface){await queryInterface.sequelize.transaction(async transaction=>{
  await queryInterface.sequelize.query(`CREATE TABLE pos_kitchen_tickets (
   id uuid PRIMARY KEY, merchant_id uuid NOT NULL, order_id uuid NOT NULL, origin_order_id uuid NOT NULL,
   order_revision integer NOT NULL CHECK(order_revision>=1), kind text NOT NULL CHECK(kind IN ('initial','addition')),
   snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'), table_info jsonb,
   status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','preparing','ready','delivered','cancelled')),
   revision integer NOT NULL DEFAULT 1 CHECK(revision>=1), notice text,
   created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), accepted_at timestamptz,
   UNIQUE(merchant_id,origin_order_id,order_revision,kind),
   FOREIGN KEY(merchant_id,order_id) REFERENCES pos_order_drafts(merchant_id,id),
   FOREIGN KEY(merchant_id,origin_order_id) REFERENCES pos_order_drafts(merchant_id,id)
  )`,{transaction});
  await queryInterface.sequelize.query("CREATE INDEX pos_kitchen_active ON pos_kitchen_tickets(merchant_id,created_at,id) WHERE status IN ('new','preparing','ready')",{transaction});
 });},
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
