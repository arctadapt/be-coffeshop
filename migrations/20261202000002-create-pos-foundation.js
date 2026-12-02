'use strict';
// Additive operational POS schema. Existing scheduled shifts and sales stay untouched.
const statements = [
  `CREATE TABLE pos_branch_settings (
    merchant_id uuid PRIMARY KEY REFERENCES merchants(id),
    timezone text NOT NULL DEFAULT 'Asia/Jakarta',
    business_day_cutoff time NOT NULL DEFAULT '00:00',
    operating_status text NOT NULL DEFAULT 'closed' CHECK (operating_status IN ('open','closing','closed')),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE pos_terminals (
    id uuid PRIMARY KEY,
    merchant_id uuid NOT NULL REFERENCES merchants(id),
    label varchar(80) NOT NULL CHECK (length(trim(label)) > 0),
    credential_hash text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    UNIQUE (merchant_id,id),
    UNIQUE (merchant_id,label)
  )`,
  `CREATE TABLE pos_cashiers (
    id uuid PRIMARY KEY,
    merchant_id uuid NOT NULL REFERENCES merchants(id),
    user_id uuid NOT NULL REFERENCES users(id),
    pin_hash text NOT NULL,
    pin_lookup_hash text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (merchant_id,id),
    UNIQUE (merchant_id,user_id),
    UNIQUE (merchant_id,pin_lookup_hash),
    UNIQUE (merchant_id,id,user_id)
  )`,
  `CREATE TABLE pos_shifts (
    id uuid PRIMARY KEY,
    merchant_id uuid NOT NULL REFERENCES merchants(id),
    terminal_id uuid NOT NULL,
    cashier_id uuid NOT NULL,
    cashier_user_id uuid NOT NULL REFERENCES users(id),
    opened_by uuid NOT NULL REFERENCES users(id),
    business_date date NOT NULL,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closing','closed','force_closed','needs_review')),
    opening_cash bigint NOT NULL CHECK (opening_cash BETWEEN 0 AND 2147483647),
    opened_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz,
    closing_snapshot jsonb,
    UNIQUE (merchant_id,id),
    FOREIGN KEY (merchant_id,terminal_id) REFERENCES pos_terminals(merchant_id,id),
    FOREIGN KEY (merchant_id,cashier_id,cashier_user_id) REFERENCES pos_cashiers(merchant_id,id,user_id),
    CHECK ((status IN ('closed','force_closed') AND closed_at IS NOT NULL AND closing_snapshot IS NOT NULL)
      OR (status IN ('active','closing','needs_review') AND closed_at IS NULL AND closing_snapshot IS NULL)),
    CHECK (closed_at IS NULL OR closed_at >= opened_at)
  )`,
  `CREATE UNIQUE INDEX pos_shift_active_terminal ON pos_shifts(terminal_id)
    WHERE status IN ('active','closing','needs_review')`,
  `CREATE UNIQUE INDEX pos_shift_active_cashier ON pos_shifts(cashier_user_id)
    WHERE status IN ('active','closing','needs_review')`,
  `CREATE INDEX pos_shift_business_date ON pos_shifts(merchant_id,business_date)`,
  `CREATE TABLE pos_cash_movements (
    id uuid PRIMARY KEY,
    merchant_id uuid NOT NULL,
    shift_id uuid NOT NULL,
    actor_id uuid NOT NULL REFERENCES users(id),
    direction text NOT NULL CHECK (direction IN ('in','out')),
    amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 2147483647),
    reason varchar(500) NOT NULL CHECK (length(trim(reason)) > 0),
    reversal_of uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (merchant_id,id),
    UNIQUE (reversal_of),
    FOREIGN KEY (merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id),
    FOREIGN KEY (merchant_id,reversal_of) REFERENCES pos_cash_movements(merchant_id,id),
    CHECK (reversal_of IS NULL OR reversal_of <> id)
  )`,
  `CREATE INDEX pos_cash_movements_shift ON pos_cash_movements(merchant_id,shift_id)`,
  `CREATE TABLE pos_closing_declarations (
    id uuid PRIMARY KEY,
    merchant_id uuid NOT NULL,
    shift_id uuid NOT NULL,
    actor_id uuid NOT NULL REFERENCES users(id),
    revision integer NOT NULL CHECK (revision >= 1),
    actual jsonb NOT NULL CHECK (jsonb_typeof(actual) = 'object'),
    reason varchar(500),
    declared_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id),
    UNIQUE (shift_id,revision),
    CHECK (revision = 1 OR length(trim(coalesce(reason,''))) > 0)
  )`,
  `CREATE TABLE pos_audit_events (
    id uuid PRIMARY KEY,
    merchant_id uuid NOT NULL REFERENCES merchants(id),
    actor_id uuid NOT NULL REFERENCES users(id),
    shift_id uuid,
    event_type varchar(80) NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id)
  )`,
  `CREATE INDEX pos_audit_branch_time ON pos_audit_events(merchant_id,created_at)`
];
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async transaction => {
      for (const sql of statements) await queryInterface.sequelize.query(sql, { transaction });
    });
  },
  async down() {
    throw new Error('POS foundation rollback requires a reviewed data-preserving migration');
  }
};
