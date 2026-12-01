'use strict';
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.sequelize.query(`CREATE TABLE dining_tables (
  id uuid PRIMARY KEY,
  merchant_id uuid NOT NULL REFERENCES merchants(id),
  label varchar(40) NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 40),
  qr_token uuid NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, label)
)`, { transaction });
    });
  },
  async down() {
    throw new Error('Dining table rollback requires a reviewed data-preserving migration');
  },
};
