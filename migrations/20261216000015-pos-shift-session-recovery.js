'use strict';
module.exports={async up(q){await q.sequelize.transaction(async transaction=>{
 await q.sequelize.query(`CREATE TABLE pos_shift_session_requests(
 id uuid PRIMARY KEY,merchant_id uuid NOT NULL,shift_id uuid NOT NULL,cashier_user_id uuid NOT NULL REFERENCES users(id),
 previous_session_id uuid NOT NULL,requested_session_id uuid NOT NULL CHECK(requested_session_id<>previous_session_id),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','expired')),
 created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,
 approved_by uuid REFERENCES users(id),approved_at timestamptz,reason varchar(500),
 CHECK((status='approved')=(approved_at IS NOT NULL AND approved_by IS NOT NULL AND reason IS NOT NULL)),
 FOREIGN KEY(merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id))`,{transaction});
 await q.sequelize.query("CREATE UNIQUE INDEX pos_shift_session_requests_pending ON pos_shift_session_requests(merchant_id,shift_id) WHERE status='pending'",{transaction});
});},async down(){throw new Error('Use reviewed data-preserving migration');}};
