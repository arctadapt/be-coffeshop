'use strict';
// Unpaid POS drafts only; no financial transaction exists until payment integration.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   await queryInterface.sequelize.query(`CREATE TABLE pos_order_drafts (
    id uuid PRIMARY KEY,
    merchant_id uuid NOT NULL,
    shift_id uuid NOT NULL,
    cashier_user_id uuid NOT NULL REFERENCES users(id),
    customer_name varchar(100) NOT NULL CHECK(length(trim(customer_name)) BETWEEN 2 AND 100),
    order_type text NOT NULL CHECK(order_type IN ('dine_in','takeaway')),
    status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','cancelled')),
    revision integer NOT NULL DEFAULT 1 CHECK(revision>=1),
    initial_request_hash text NOT NULL,
    snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
    cancelled_reason varchar(500),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY(merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id),
    CHECK ((status='pending' AND cancelled_reason IS NULL) OR (status='cancelled' AND length(trim(coalesce(cancelled_reason,'')))>0))
   )`,{transaction});
   await queryInterface.sequelize.query('CREATE INDEX pos_order_drafts_shift ON pos_order_drafts(merchant_id,shift_id,status,created_at DESC,id)',{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
