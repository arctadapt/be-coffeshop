'use strict';
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   await queryInterface.sequelize.query('ALTER TABLE dining_tables ADD COLUMN occupied_at timestamptz, ADD COLUMN occupancy_revision integer NOT NULL DEFAULT 0 CHECK(occupancy_revision>=0)',{transaction});
   await queryInterface.sequelize.query("UPDATE dining_tables d SET occupied_at=now(),occupancy_revision=1 WHERE EXISTS (SELECT 1 FROM pos_order_drafts o WHERE o.merchant_id=d.merchant_id AND o.status='pending' AND o.snapshot->'table'->>'id'=d.id::text)",{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
