'use strict';
module.exports={async up(q){await q.sequelize.transaction(async transaction=>{
 await q.sequelize.query("ALTER TABLE pos_payments ADD CONSTRAINT pos_payments_order_refund_identity UNIQUE(merchant_id,order_id,id)",{transaction});
 await q.sequelize.query(`DO $$ DECLARE fk record; BEGIN
 FOR fk IN SELECT conname FROM pg_constraint WHERE conrelid='pos_refunds'::regclass AND confrelid='pos_payments'::regclass AND contype='f' LOOP
 EXECUTE format('ALTER TABLE pos_refunds DROP CONSTRAINT %I',fk.conname);
 END LOOP; END $$`,{transaction});
 await q.sequelize.query("ALTER TABLE pos_refunds ADD CONSTRAINT pos_refunds_original_payment_fk FOREIGN KEY(merchant_id,order_id,payment_id) REFERENCES pos_payments(merchant_id,order_id,id)",{transaction});
});},async down(){throw new Error('Use reviewed data-preserving migration');}};
