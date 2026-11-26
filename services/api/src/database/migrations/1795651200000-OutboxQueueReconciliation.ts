import type { MigrationInterface, QueryRunner } from 'typeorm';

export class OutboxQueueReconciliation1795651200000 implements MigrationInterface {
  name = 'OutboxQueueReconciliation1795651200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE outbox_events ADD COLUMN queue_checked_at timestamptz`);
    await queryRunner.query(`
      CREATE INDEX ix_outbox_events_queue_reconciliation
      ON outbox_events (COALESCE(queue_checked_at, '-infinity'::timestamptz), id)
      WHERE enqueued_at IS NOT NULL AND processed_at IS NULL AND dead_lettered_at IS NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    void queryRunner;
    throw new Error('MOVY schema migrations are forward-only. Create a reviewed compensating migration instead of dropping schema state.');
  }
}
