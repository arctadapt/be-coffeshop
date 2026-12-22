'use strict';
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.query(`CREATE TABLE menu_best_sellers (
   merchant_id uuid NOT NULL REFERENCES merchants(id),
   product_id uuid NOT NULL REFERENCES products(id),
   position integer NOT NULL CHECK(position BETWEEN 1 AND 8),
   PRIMARY KEY(merchant_id,product_id), UNIQUE(merchant_id,position)
  );`);
 },
 async down(queryInterface){await queryInterface.sequelize.query('DROP TABLE menu_best_sellers');}
};
