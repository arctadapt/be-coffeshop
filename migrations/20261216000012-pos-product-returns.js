'use strict';
module.exports={async up(q){await q.sequelize.query(`CREATE TABLE pos_product_returns(
 id uuid PRIMARY KEY,merchant_id uuid NOT NULL,order_id uuid NOT NULL,shift_id uuid NOT NULL,operation_id uuid NOT NULL,
 line_index integer NOT NULL CHECK(line_index>=0),quantity integer NOT NULL CHECK(quantity>0),
 disposition text NOT NULL CHECK(disposition IN ('discarded','quality_review')),
 product_snapshot jsonb NOT NULL CHECK(jsonb_typeof(product_snapshot)='object'),created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(merchant_id,order_id,shift_id,operation_id) REFERENCES pos_refund_operations(merchant_id,order_id,shift_id,id),
 UNIQUE(operation_id,line_index))`);await q.sequelize.query('CREATE INDEX pos_product_returns_order ON pos_product_returns(merchant_id,order_id,line_index)');},async down(){throw new Error('Use reviewed data-preserving migration');}};
