'use strict';
module.exports={async up(q){await q.sequelize.transaction(async transaction=>{
 await q.sequelize.query("ALTER TABLE pos_qris_attempts ADD COLUMN last_verified_at timestamptz, ADD COLUMN last_remote_status varchar(32), ADD COLUMN review_reason varchar(80)",{transaction});
 await q.sequelize.query("ALTER TABLE pos_qris_attempts ADD CONSTRAINT pos_qris_observation_pair CHECK((last_verified_at IS NULL)=(last_remote_status IS NULL)), ADD CONSTRAINT pos_qris_review_reason_scope CHECK(review_reason IS NULL OR status='review')",{transaction});
});},async down(){throw new Error('Use reviewed data-preserving migration');}};
