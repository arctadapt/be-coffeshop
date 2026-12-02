'use strict';
// QA print outbox: document creation is atomic with final order settlement.
module.exports={
 async up(queryInterface){
  await queryInterface.sequelize.transaction(async transaction=>{
   for(const sql of [
    `CREATE TABLE pos_print_jobs (
      id uuid PRIMARY KEY, merchant_id uuid NOT NULL, order_id uuid NOT NULL, shift_id uuid NOT NULL,
      kind text NOT NULL CHECK(kind IN ('paid_receipt','kitchen_ticket')),
      snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
      order_revision integer NOT NULL CHECK(order_revision>=1),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(merchant_id,order_id,kind), UNIQUE(merchant_id,shift_id,id),
      FOREIGN KEY(merchant_id,order_id) REFERENCES pos_order_drafts(merchant_id,id),
      FOREIGN KEY(merchant_id,shift_id) REFERENCES pos_shifts(merchant_id,id)
    )`,
    `CREATE TABLE pos_print_attempts (
      id uuid PRIMARY KEY, merchant_id uuid NOT NULL, shift_id uuid NOT NULL, job_id uuid NOT NULL,
      actor_id uuid NOT NULL REFERENCES users(id), attempt_no integer NOT NULL CHECK(attempt_no>=1),
      reason varchar(500), status text NOT NULL DEFAULT 'started' CHECK(status IN ('started','confirmed','failed','unknown')),
      result_note varchar(500), created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
      FOREIGN KEY(merchant_id,shift_id,job_id) REFERENCES pos_print_jobs(merchant_id,shift_id,id),
      UNIQUE(job_id,attempt_no),
      CHECK((attempt_no=1 AND reason IS NULL) OR (attempt_no>1 AND length(trim(coalesce(reason,'')))>0)),
      CHECK((status='started' AND completed_at IS NULL AND result_note IS NULL) OR (status<>'started' AND completed_at IS NOT NULL AND (status='confirmed' OR length(trim(coalesce(result_note,'')))>0)))
    )`,
    "CREATE UNIQUE INDEX pos_print_one_open ON pos_print_attempts(job_id) WHERE status='started'",
    "CREATE INDEX pos_print_shift ON pos_print_jobs(merchant_id,shift_id,created_at DESC,id)"
   ])await queryInterface.sequelize.query(sql,{transaction});
  });
 },
 async down(){throw new Error('Use reviewed data-preserving migration');}
};
