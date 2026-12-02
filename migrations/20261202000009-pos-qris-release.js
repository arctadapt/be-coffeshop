'use strict';
// Preserve failed attempts and approval history; release never erases a payment.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   for(const sql of [
    "ALTER TABLE pos_qris_attempts DROP CONSTRAINT pos_qris_attempts_status_check",
    "ALTER TABLE pos_qris_attempts ADD CONSTRAINT pos_qris_attempts_status_check CHECK(status IN ('creating','unknown','pending','failed','review','settled','released'))",
    "ALTER TABLE pos_qris_attempts ADD COLUMN released_at timestamptz, ADD COLUMN released_by uuid REFERENCES users(id), ADD COLUMN release_reason varchar(500), ADD COLUMN release_remote_status text",
    "ALTER TABLE pos_qris_attempts ADD CONSTRAINT pos_qris_release_metadata CHECK ((released_at IS NULL AND released_by IS NULL AND release_reason IS NULL AND release_remote_status IS NULL AND status<>'released') OR (released_at IS NOT NULL AND released_by IS NOT NULL AND length(trim(coalesce(release_reason,'')))>0 AND release_remote_status IN ('expire','cancel','deny','failure') AND payment_id IS NULL AND status IN ('released','review')))",
    "DROP INDEX pos_qris_unresolved_order",
    "CREATE UNIQUE INDEX pos_qris_unresolved_order ON pos_qris_attempts(merchant_id,order_id) WHERE released_at IS NULL AND status<>'settled'"
   ])await queryInterface.sequelize.query(sql,{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
