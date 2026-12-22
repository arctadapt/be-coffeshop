'use strict';
// The original shift and cashier remain immutable; service responsibility can move.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   for(const sql of [
    'ALTER TABLE pos_order_drafts ADD COLUMN service_shift_id uuid',
    'UPDATE pos_order_drafts SET service_shift_id=shift_id',
    'ALTER TABLE pos_order_drafts ADD CONSTRAINT pos_order_service_shift_fk FOREIGN KEY(merchant_id,service_shift_id) REFERENCES pos_shifts(merchant_id,id)',
    "ALTER TABLE pos_order_drafts ADD CONSTRAINT pos_order_service_scope CHECK(service_shift_id IS NOT NULL OR status='pending')",
    'CREATE INDEX pos_order_service_queue ON pos_order_drafts(merchant_id,service_shift_id,status,created_at,id)',
    `CREATE TABLE pos_order_handovers (
      id uuid PRIMARY KEY, merchant_id uuid NOT NULL, order_id uuid NOT NULL, source_shift_id uuid NOT NULL,
      target_shift_id uuid, business_date date NOT NULL, queued_by uuid NOT NULL REFERENCES users(id),
      claimed_by uuid REFERENCES users(id), queued_at timestamptz NOT NULL DEFAULT now(), claimed_at timestamptz,
      queued_revision integer NOT NULL CHECK(queued_revision>=1), claimed_revision integer,
      FOREIGN KEY(merchant_id,order_id) REFERENCES pos_order_drafts(merchant_id,id),
      FOREIGN KEY(merchant_id,source_shift_id) REFERENCES pos_shifts(merchant_id,id),
      FOREIGN KEY(merchant_id,target_shift_id) REFERENCES pos_shifts(merchant_id,id),
      CHECK((target_shift_id IS NULL AND claimed_by IS NULL AND claimed_at IS NULL AND claimed_revision IS NULL) OR
        (target_shift_id IS NOT NULL AND target_shift_id<>source_shift_id AND claimed_by IS NOT NULL AND claimed_at IS NOT NULL AND claimed_revision>queued_revision))
    )`,
    'CREATE UNIQUE INDEX pos_handover_open_order ON pos_order_handovers(merchant_id,order_id) WHERE target_shift_id IS NULL',
    'CREATE INDEX pos_handover_branch_queue ON pos_order_handovers(merchant_id,business_date,queued_at,id) WHERE target_shift_id IS NULL'
   ])await queryInterface.sequelize.query(sql,{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
