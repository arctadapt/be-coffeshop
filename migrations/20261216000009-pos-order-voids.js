'use strict';
module.exports={async up(q){await q.sequelize.query(`CREATE TABLE pos_order_voids (
 id uuid PRIMARY KEY,merchant_id uuid NOT NULL,order_id uuid NOT NULL,shift_id uuid NOT NULL,
 manager_user_id uuid NOT NULL REFERENCES users(id),kind text NOT NULL CHECK(kind IN ('line','cancel')),
 order_revision integer NOT NULL CHECK(order_revision>=1),reason varchar(500) NOT NULL CHECK(length(trim(reason))>0),
 request_hash varchar(64) NOT NULL,before_snapshot jsonb NOT NULL,after_snapshot jsonb NOT NULL,
 kitchen_changes jsonb NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(merchant_id,order_id) REFERENCES pos_order_drafts(merchant_id,id),
 FOREIGN KEY(merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id),
 UNIQUE(merchant_id,order_id,order_revision)
 )`);},async down(){throw new Error('Use reviewed data-preserving migration');}};
