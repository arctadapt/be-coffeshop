'use strict';
// Structured recipes use positive integer quantities in the material's stored base unit.
// No inventory reservations or financial state changes are performed by this migration.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   await queryInterface.sequelize.query(`CREATE TABLE pos_recipe_versions(
    id uuid PRIMARY KEY, merchant_id uuid NOT NULL REFERENCES merchants(id),
    product_id uuid NOT NULL REFERENCES products(id),
    revision integer NOT NULL CHECK(revision>=1),
    recipe jsonb NOT NULL CHECK(jsonb_typeof(recipe)='object'),
    created_by uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(merchant_id,product_id,revision)
   )`,{transaction});
   await queryInterface.sequelize.query('CREATE INDEX pos_recipe_latest ON pos_recipe_versions(merchant_id,product_id,revision DESC)',{transaction});
  });
 },
 async down(){throw new Error('Use a reviewed data-preserving migration');}
};
