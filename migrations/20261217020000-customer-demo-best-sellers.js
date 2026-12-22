'use strict';
module.exports={
 async up(q){await q.sequelize.query(`CREATE TABLE customer_demo_best_sellers (
 merchant_id uuid NOT NULL REFERENCES merchants(id),
 scope varchar(32) NOT NULL CHECK(scope ~ '^[a-f0-9]{32}$'),
 product_ids jsonb NOT NULL CHECK(jsonb_typeof(product_ids)='array' AND jsonb_array_length(product_ids)<=8),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(merchant_id,scope)
 );`);},
 async down(q){await q.sequelize.query('DROP TABLE customer_demo_best_sellers');}
};
