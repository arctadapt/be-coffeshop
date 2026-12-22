'use strict';
module.exports={async up(q){await q.sequelize.transaction(async transaction=>{
 await q.sequelize.query("ALTER TABLE pos_kitchen_tickets ADD COLUMN correction_pending boolean NOT NULL DEFAULT false, ADD COLUMN correction_note text, ADD COLUMN correction_ack_at timestamptz, ADD COLUMN correction_ack_by uuid REFERENCES users(id), ADD CONSTRAINT pos_kitchen_correction_ack CHECK ((correction_ack_at IS NULL)=(correction_ack_by IS NULL) AND (NOT correction_pending OR (correction_note IS NOT NULL AND correction_ack_at IS NULL)))",{transaction});
 await q.sequelize.query("CREATE INDEX pos_kitchen_correction_pending ON pos_kitchen_tickets(merchant_id,created_at,id) WHERE correction_pending=true",{transaction});
});},async down(){throw new Error('Use reviewed data-preserving migration');}};
