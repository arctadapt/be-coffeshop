'use strict';
module.exports={async up(q){await q.sequelize.query(`CREATE TABLE pos_kitchen_staff(
 merchant_id uuid NOT NULL REFERENCES merchants(id),user_id uuid NOT NULL REFERENCES users(id),
 active boolean NOT NULL DEFAULT true,updated_by uuid NOT NULL REFERENCES users(id),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(merchant_id,user_id))`);},async down(){throw new Error('Use reviewed data-preserving migration');}};
