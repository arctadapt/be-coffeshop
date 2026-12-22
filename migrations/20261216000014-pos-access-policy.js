'use strict';
module.exports={async up(q){await q.sequelize.query(`CREATE TABLE pos_access_policies(
 merchant_id uuid PRIMARY KEY REFERENCES merchants(id),staff_cashier_required boolean NOT NULL DEFAULT false,
 updated_by uuid NOT NULL REFERENCES users(id),updated_at timestamptz NOT NULL DEFAULT now())`);},async down(){throw new Error('Use reviewed data-preserving migration');}};
