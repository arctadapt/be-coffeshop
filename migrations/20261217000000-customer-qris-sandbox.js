'use strict';
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.query(`CREATE TABLE customer_qris_sandbox_orders (
   id uuid PRIMARY KEY, merchant_id uuid NOT NULL REFERENCES merchants(id), table_id uuid NOT NULL REFERENCES dining_tables(id),
   request_hash varchar(64) NOT NULL, gateway_order_id varchar(50) NOT NULL UNIQUE, gateway_transaction_id varchar(120),
   amount integer NOT NULL CHECK(amount>0), snapshot jsonb NOT NULL,
   status varchar(16) NOT NULL DEFAULT 'creating' CHECK(status IN ('creating','unknown','pending','settled','failed','review')),
   qr_url text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
  ); CREATE INDEX customer_qris_sandbox_scope_idx ON customer_qris_sandbox_orders(merchant_id,table_id,created_at);`);
 },
 async down(queryInterface){await queryInterface.sequelize.query('DROP TABLE customer_qris_sandbox_orders');}
};
