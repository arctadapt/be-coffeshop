'use strict';
module.exports={async up(q){await q.sequelize.query("ALTER TABLE pos_closing_declarations ADD COLUMN actual_source text NOT NULL DEFAULT 'manual_all' CHECK(actual_source IN ('manual_all','cash_count_ledger_noncash'))");},async down(){throw new Error('Use reviewed data-preserving migration');}};
