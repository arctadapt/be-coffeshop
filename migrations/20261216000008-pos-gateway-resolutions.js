'use strict';
module.exports={async up(q){await q.sequelize.transaction(async transaction=>{
 await q.sequelize.query("ALTER TABLE pos_qris_attempts ADD CONSTRAINT pos_qris_attempts_merchant_id_unique UNIQUE(merchant_id,id)",{transaction});
 await q.sequelize.query("ALTER TABLE pos_payments ADD CONSTRAINT pos_payments_merchant_id_unique UNIQUE(merchant_id,id)",{transaction});
 await q.sequelize.query(`CREATE TABLE pos_gateway_resolutions(
 id uuid PRIMARY KEY,merchant_id uuid NOT NULL,attempt_id uuid NOT NULL,payment_id uuid NOT NULL,
 manager_user_id uuid NOT NULL REFERENCES users(id),reason varchar(500) NOT NULL CHECK(length(trim(reason))>0),
 decision text NOT NULL CHECK(decision='accept_late_settlement'),created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(merchant_id,attempt_id),UNIQUE(payment_id),
 FOREIGN KEY(merchant_id,attempt_id) REFERENCES pos_qris_attempts(merchant_id,id),
 FOREIGN KEY(merchant_id,payment_id) REFERENCES pos_payments(merchant_id,id))`,{transaction});
});},async down(){throw new Error('Use reviewed data-preserving migration');}};
