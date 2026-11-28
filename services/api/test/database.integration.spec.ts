import { randomUUID } from 'node:crypto';
import { DataSource, type MigrationInterface, type QueryRunner } from 'typeorm';
import { jest } from '@jest/globals';
import { createDataSourceOptions } from '../src/database/data-source.js';
import {
  assertPassengerTestDatabaseReady,
  assertPassengerTestDataSourceConfiguration,
} from '../src/database/migrations/migration-safety.js';
import { OutboxQueueReconciliation1795651200000 } from '../src/database/migrations/1795651200000-OutboxQueueReconciliation.js';
import { JobIdempotencyService } from '../src/queues/idempotency.service.js';
import type { EntityManager } from 'typeorm';

const databaseUrl = process.env.MOVY_TEST_DATABASE_URL;

describe('PostgreSQL and PostGIS migrations', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource({ ...createDataSourceOptions(databaseUrl!), logging: false });
    assertPassengerTestDataSourceConfiguration(dataSource.options);
    await dataSource.initialize();
    await assertPassengerTestDatabaseReady(dataSource);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('installs PostGIS and the versioned schema without synchronize', async () => {
    expect(dataSource.options.synchronize).toBe(false);
    const postgis = await dataSource.query('SELECT postgis_full_version() AS version') as Array<{ version: string }>;
    const tables = await dataSource.query(
      `SELECT to_regclass('public.users') AS users, to_regclass('public.ledger_entries') AS ledger_entries,
        to_regclass('public.auth_sessions') AS auth_sessions, to_regclass('public.currencies') AS currencies,
        to_regclass('public.outbox_events') AS outbox_events`,
    ) as Array<{ users: string; ledger_entries: string; auth_sessions: string; currencies: string; outbox_events: string }>;
    expect(postgis[0]?.version).toMatch(/POSTGIS=/);
    expect(tables[0]).toEqual({
      users: 'users',
      ledger_entries: 'ledger_entries',
      auth_sessions: 'auth_sessions',
      currencies: 'currencies',
      outbox_events: 'outbox_events',
    });
    const seededCurrencies = await dataSource.query(`SELECT code, minor_unit FROM currencies ORDER BY code`) as Array<{ code: string; minor_unit: number }>;
    expect(seededCurrencies).toContainEqual({ code: 'BRL', minor_unit: 2 });
    const adminPermissions = await dataSource.query(
      `SELECT p.code FROM role_permissions rp
       INNER JOIN roles r ON r.id = rp.role_id
       INNER JOIN permissions p ON p.id = rp.permission_id
       WHERE r.code = 'platform_admin'`,
    ) as Array<{ code: string }>;
    expect(adminPermissions.map(({ code }) => code)).toEqual(expect.arrayContaining(['users:manage', 'roles:manage', 'audit:read']));
  });

  it('maps every declared entity column to a column created by the migrations', async () => {
    const actualRows = await dataSource.query(
      `SELECT table_name, column_name
       FROM information_schema.columns
       WHERE table_schema = current_schema()`,
    ) as Array<{ table_name: string; column_name: string }>;
    const actualColumns = new Set(actualRows.map(({ table_name, column_name }) => `${table_name}.${column_name}`));
    const missingColumns = dataSource.entityMetadatas.flatMap((entity) =>
      entity.columns
        .filter((column) => !actualColumns.has(`${entity.tableName}.${column.databaseName}`))
        .map((column) => `${entity.tableName}.${column.databaseName}`),
    );

    expect(missingColumns).toEqual([]);
  });

  it('refuses a destructive down migration for the forward-only outbox schema', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const migration = new OutboxQueueReconciliation1795651200000();

    await expect(migration.down({ query } as unknown as QueryRunner)).rejects.toThrow(/forward-only/);
    expect(query).not.toHaveBeenCalled();
  });

  it('rolls back DDL and migration history when a migration fails', async () => {
    const tableName = `movy_failed_migration_${randomUUID().replaceAll('-', '')}`;
    const migrationName = `FailingIntegrationMigration${Date.now()}`;
    class FailingIntegrationMigration implements MigrationInterface {
      name = migrationName;

      async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE ${tableName} (id integer PRIMARY KEY)`);
        throw new Error('intentional migration failure for rollback validation');
      }

      async down(): Promise<void> {}
    }

    const migrationSource = new DataSource({
      ...createDataSourceOptions(databaseUrl!),
      migrations: [FailingIntegrationMigration],
      logging: false,
    });
    await migrationSource.initialize();
    try {
      await expect(migrationSource.runMigrations({ transaction: 'all' }))
        .rejects.toThrow('intentional migration failure for rollback validation');
      const table = await migrationSource.query('SELECT to_regclass($1) AS table_name', [`public.${tableName}`]) as Array<{ table_name: string | null }>;
      expect(table[0]?.table_name).toBeNull();
      const history = await migrationSource.query(
        'SELECT count(*)::int AS migration_count FROM migrations WHERE name = $1',
        [migrationName],
      ) as Array<{ migration_count: number }>;
      expect(history[0]?.migration_count).toBe(0);
    } finally {
      if (migrationSource.isInitialized) await migrationSource.destroy();
    }
  });

  it('enforces audit append-only storage', async () => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO audit_events (id, event_type, resource_type, source, metadata)
       VALUES ($1, 'test.audit.created', 'test', 'system', '{}'::jsonb)`,
      [id],
    );
    await expect(dataSource.query('UPDATE audit_events SET source = $2 WHERE id = $1', [id, 'api']))
      .rejects.toThrow(/append-only/);
    await expect(dataSource.query('DELETE FROM audit_events WHERE id = $1', [id]))
      .rejects.toThrow(/append-only/);
  });

  it('requires balanced, same-currency ledger postings and freezes posted entries', async () => {
    const debitAccount = randomUUID();
    const creditAccount = randomUUID();
    const transactionId = randomUUID();
    await dataSource.query(`INSERT INTO currencies (code, minor_unit) VALUES ('TST', 2) ON CONFLICT DO NOTHING`);
    await expect(dataSource.query(
      `INSERT INTO ledger_accounts (code, name, account_type, currency) VALUES ('test-invalid', 'Invalid currency', 'asset', 'ZZZ')`,
    )).rejects.toThrow(/foreign key constraint/);
    await dataSource.query(
      `INSERT INTO ledger_accounts (id, code, name, account_type, currency)
       VALUES ($1, $2, 'Test debit account', 'asset', 'TST'), ($3, $4, 'Test credit account', 'liability', 'TST')`,
      [debitAccount, `d-${debitAccount.replaceAll('-', '')}`, creditAccount, `c-${creditAccount.replaceAll('-', '')}`],
    );
    await expect(dataSource.query(`UPDATE currencies SET minor_unit = 0 WHERE code = 'TST'`))
      .rejects.toThrow(/minor unit is immutable/);
    await dataSource.query(
      `INSERT INTO ledger_transactions (id, idempotency_key, currency)
       VALUES ($1, $2, 'TST')`,
      [transactionId, `test-ledger-${transactionId}`],
    );
    await dataSource.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, side, amount_minor)
       VALUES ($1, $2, 'debit', 1250), ($1, $3, 'credit', 1250)`,
      [transactionId, debitAccount, creditAccount],
    );
    await dataSource.query(
      `UPDATE ledger_transactions SET status = 'posted', posted_at = now() WHERE id = $1`,
      [transactionId],
    );
    await expect(dataSource.query(
      'UPDATE ledger_entries SET amount_minor = 1300 WHERE transaction_id = $1',
      [transactionId],
    )).rejects.toThrow(/posted ledger transactions are immutable|entries of posted ledger transactions are immutable/);
    await expect(dataSource.query(
      'UPDATE ledger_transactions SET description = $2 WHERE id = $1',
      [transactionId, 'altered'],
    )).rejects.toThrow(/posted ledger transactions are immutable/);
    await expect(dataSource.query(
      'UPDATE ledger_accounts SET name = $2 WHERE id = $1',
      [debitAccount, 'renamed after posting'],
    )).rejects.toThrow(/posted ledger account definition is immutable/);
    await expect(dataSource.query(
      'UPDATE ledger_entries SET transaction_id = $2 WHERE transaction_id = $1',
      [transactionId, randomUUID()],
    )).rejects.toThrow(/entries of posted ledger transactions are immutable/);

    const reversalId = randomUUID();
    await dataSource.query(
      `INSERT INTO ledger_transactions (id, idempotency_key, currency, reversal_of_id)
       VALUES ($1, $2, 'TST', $3)`,
      [reversalId, `test-ledger-reversal-${reversalId}`, transactionId],
    );
    await dataSource.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, side, amount_minor)
       VALUES ($1, $2, 'credit', 1250), ($1, $3, 'debit', 1250)`,
      [reversalId, debitAccount, creditAccount],
    );
    await dataSource.query(
      `UPDATE ledger_transactions SET status = 'posted', posted_at = now() WHERE id = $1`,
      [reversalId],
    );
    await expect(dataSource.query(
      'UPDATE ledger_transactions SET description = $2 WHERE id = $1',
      [reversalId, 'altered reversal'],
    )).rejects.toThrow(/posted ledger transactions are immutable/);

    const invalidReversalOriginalId = randomUUID();
    await dataSource.query(
      `INSERT INTO ledger_transactions (id, idempotency_key, currency)
       VALUES ($1, $2, 'TST')`,
      [invalidReversalOriginalId, `test-ledger-reversal-original-${invalidReversalOriginalId}`],
    );
    await dataSource.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, side, amount_minor)
       VALUES ($1, $2, 'debit', 1250), ($1, $3, 'credit', 1250)`,
      [invalidReversalOriginalId, debitAccount, creditAccount],
    );
    await dataSource.query(
      `UPDATE ledger_transactions SET status = 'posted', posted_at = now() WHERE id = $1`,
      [invalidReversalOriginalId],
    );

    const incorrectReversalId = randomUUID();
    await dataSource.query(
      `INSERT INTO ledger_transactions (id, idempotency_key, currency, reversal_of_id)
       VALUES ($1, $2, 'TST', $3)`,
      [incorrectReversalId, `test-ledger-invalid-reversal-${incorrectReversalId}`, invalidReversalOriginalId],
    );
    await dataSource.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, side, amount_minor)
       VALUES ($1, $2, 'credit', 1249), ($1, $3, 'debit', 1249)`,
      [incorrectReversalId, debitAccount, creditAccount],
    );
    await expect(dataSource.query(
      `UPDATE ledger_transactions SET status = 'posted', posted_at = now() WHERE id = $1`,
      [incorrectReversalId],
    )).rejects.toThrow(/reversal entries must exactly negate the original entries/);

    const unbalancedId = randomUUID();
    await dataSource.query(
      `INSERT INTO ledger_transactions (id, idempotency_key, currency)
       VALUES ($1, $2, 'TST')`,
      [unbalancedId, `test-ledger-unbalanced-${unbalancedId}`],
    );
    await dataSource.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, side, amount_minor)
       VALUES ($1, $2, 'debit', 1250), ($1, $3, 'credit', 1249)`,
      [unbalancedId, debitAccount, creditAccount],
    );
    await expect(dataSource.query(
      `UPDATE ledger_transactions SET status = 'posted', posted_at = now() WHERE id = $1`,
      [unbalancedId],
    )).rejects.toThrow(/at least two balanced entries/);
  });

  it('rolls back the complete ledger transaction when deferred balance validation fails', async () => {
    const debitAccount = randomUUID();
    const creditAccount = randomUUID();
    const transactionId = randomUUID();
    const idempotencyKey = `test-ledger-rollback-${transactionId}`;

    await expect(dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO ledger_accounts (id, code, name, account_type, currency)
         VALUES ($1, $2, 'Rollback debit', 'asset', 'BRL'), ($3, $4, 'Rollback credit', 'liability', 'BRL')`,
        [debitAccount, `d-${debitAccount.replaceAll('-', '')}`, creditAccount, `c-${creditAccount.replaceAll('-', '')}`],
      );
      await manager.query(
        `INSERT INTO ledger_transactions (id, idempotency_key, currency)
         VALUES ($1, $2, 'BRL')`,
        [transactionId, idempotencyKey],
      );
      await manager.query(
        `INSERT INTO ledger_entries (transaction_id, account_id, side, amount_minor)
         VALUES ($1, $2, 'debit', 500), ($1, $3, 'credit', 499)`,
        [transactionId, debitAccount, creditAccount],
      );
      await manager.query(
        `UPDATE ledger_transactions SET status = 'posted', posted_at = now() WHERE id = $1`,
        [transactionId],
      );
    })).rejects.toThrow(/at least two balanced entries/);

    const remaining = await dataSource.query(
      `SELECT count(*)::int AS transaction_count FROM ledger_transactions WHERE idempotency_key = $1`,
      [idempotencyKey],
    ) as Array<{ transaction_count: number }>;
    expect(remaining[0]?.transaction_count).toBe(0);
    const accounts = await dataSource.query(
      `SELECT count(*)::int AS account_count FROM ledger_accounts WHERE id IN ($1, $2)`,
      [debitAccount, creditAccount],
    ) as Array<{ account_count: number }>;
    expect(accounts[0]?.account_count).toBe(0);
  });

  it('serializes account classification changes against a concurrent ledger posting', async () => {
    const debitAccountId = randomUUID();
    const creditAccountId = randomUUID();
    const transactionId = randomUUID();
    await dataSource.query(
      `INSERT INTO ledger_accounts (id, code, name, account_type, currency)
       VALUES ($1, $2, 'Concurrency debit', 'asset', 'BRL'), ($3, $4, 'Concurrency credit', 'liability', 'BRL')`,
      [debitAccountId, `d-${debitAccountId.replaceAll('-', '')}`, creditAccountId, `c-${creditAccountId.replaceAll('-', '')}`],
    );
    await dataSource.query(
      `INSERT INTO ledger_transactions (id, idempotency_key, currency)
       VALUES ($1, $2, 'BRL')`,
      [transactionId, `concurrent-ledger-${transactionId}`],
    );
    await dataSource.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, side, amount_minor)
       VALUES ($1, $2, 'debit', 750), ($1, $3, 'credit', 750)`,
      [transactionId, debitAccountId, creditAccountId],
    );

    const posting = dataSource.createQueryRunner();
    const accountEditor = dataSource.createQueryRunner();
    await posting.connect();
    await accountEditor.connect();
    await posting.startTransaction();
    await accountEditor.startTransaction();
    try {
      await posting.query(
        `UPDATE ledger_transactions SET status = 'posted', posted_at = now() WHERE id = $1`,
        [transactionId],
      );
      await posting.query('SET CONSTRAINTS ALL IMMEDIATE');
      const pidRows = await accountEditor.query('SELECT pg_backend_pid() AS pid') as Array<{ pid: number }>;
      const editorPid = Number(pidRows[0]?.pid);
      const accountUpdate = accountEditor.query(
        `UPDATE ledger_accounts SET name = 'Concurrent rename' WHERE id = $1`,
        [debitAccountId],
      );
      void accountUpdate.catch(() => undefined);

      let blockedByPosting = false;
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const blockers = await dataSource.query(
          'SELECT cardinality(pg_blocking_pids($1::integer)) > 0 AS blocked',
          [editorPid],
        ) as Array<{ blocked: boolean }>;
        if (blockers[0]?.blocked) {
          blockedByPosting = true;
          break;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 10));
      }

      expect(blockedByPosting).toBe(true);
      await posting.commitTransaction();
      await expect(accountUpdate).rejects.toThrow(/posted ledger account definition is immutable/);
    } finally {
      if (posting.isTransactionActive) await posting.rollbackTransaction();
      if (accountEditor.isTransactionActive) await accountEditor.rollbackTransaction();
      await posting.release();
      await accountEditor.release();
    }
  });

  it('does not allow outbox event identity or payload to be rewritten or deleted', async () => {
    const eventKey = `test.outbox.immutable:${randomUUID()}`;
    const rows = await dataSource.query(
      `INSERT INTO outbox_events (event_key, event_type, payload)
       VALUES ($1, 'test.outbox.created.v1', '{"test":true}'::jsonb)
       RETURNING id`,
      [eventKey],
    ) as Array<{ id: string }>;

    await expect(dataSource.query(
      `UPDATE outbox_events SET payload = '{"test":false}'::jsonb WHERE id = $1`,
      [rows[0]!.id],
    )).rejects.toThrow(/identity and payload are immutable/);
    await expect(dataSource.query('DELETE FROM outbox_events WHERE id = $1', [rows[0]!.id]))
      .rejects.toThrow(/cannot be deleted/);
  });

  it('stores durable queue idempotency keys', async () => {
    const key = `test-job-${randomUUID()}`;
    const idempotency = new JobIdempotencyService(dataSource);
    const work = jest.fn(async (manager: EntityManager) => {
      await manager.query(
        `INSERT INTO audit_events (event_type, resource_type, resource_id, source, metadata)
         VALUES ('test.queue.processed', 'test', $1, 'worker', '{}'::jsonb)`,
        [key],
      );
      return 'done';
    });

    await expect(idempotency.run(key, 'test-consumer', work)).resolves.toEqual({ duplicate: false, result: 'done' });
    await expect(idempotency.run(key, 'test-consumer', work)).resolves.toEqual({ duplicate: true });
    expect(work).toHaveBeenCalledTimes(1);
    const events = await dataSource.query(
      `SELECT id FROM audit_events WHERE event_type = 'test.queue.processed' AND resource_id = $1`,
      [key],
    ) as unknown[];
    expect(events).toHaveLength(1);
  });
});
