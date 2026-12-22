'use strict';
// Fail rather than silently rewrite any existing duplicate active bills.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   await queryInterface.sequelize.query(`CREATE UNIQUE INDEX pos_one_open_bill_per_table ON pos_order_drafts (merchant_id, ((snapshot->'table'->>'id'))) WHERE status='pending' AND order_type='dine_in' AND snapshot->'table'->>'id' IS NOT NULL`,{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
