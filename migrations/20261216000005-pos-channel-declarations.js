'use strict';
module.exports={async up(q){await q.sequelize.query("ALTER TABLE pos_closing_declarations ADD COLUMN actual_channels jsonb CHECK(actual_channels IS NULL OR jsonb_typeof(actual_channels)='object')");},async down(){throw new Error('Use reviewed data-preserving migration');}};
