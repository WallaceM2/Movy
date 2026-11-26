import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialPlatformFoundation1795564800000 implements MigrationInterface {
  name = 'InitialPlatformFoundation1795564800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS postgis`);
    await queryRunner.query(`
      CREATE TYPE user_status AS ENUM ('pending', 'active', 'disabled');
      CREATE TYPE profile_kind AS ENUM ('passenger', 'driver', 'operator');
      CREATE TYPE ledger_account_type AS ENUM ('asset', 'liability', 'equity', 'revenue', 'expense');
      CREATE TYPE ledger_transaction_status AS ENUM ('draft', 'posted');
      CREATE TYPE ledger_entry_side AS ENUM ('debit', 'credit');

      CREATE TABLE users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email varchar(320) NOT NULL,
        password_hash varchar(255) NOT NULL,
        status user_status NOT NULL DEFAULT 'pending',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_users_email_trimmed CHECK (email = btrim(email) AND email <> '')
      );
      CREATE UNIQUE INDEX uq_users_email_normalized ON users (lower(email));

      CREATE TABLE user_profiles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        profile_kind profile_kind NOT NULL,
        display_name varchar(120),
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE roles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(80) NOT NULL UNIQUE,
        name varchar(160) NOT NULL,
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE permissions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(120) NOT NULL UNIQUE,
        description varchar(240) NOT NULL
      );
      CREATE TABLE user_roles (
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role_id uuid NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
        assigned_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, role_id)
      );
      CREATE INDEX ix_user_roles_role_id ON user_roles(role_id);
      CREATE TABLE role_permissions (
        role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE RESTRICT,
        granted_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (role_id, permission_id)
      );

      CREATE TABLE auth_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        family_id uuid NOT NULL,
        ip_hash char(64),
        user_agent varchar(512),
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_auth_sessions_expiry CHECK (expires_at > created_at)
      );
      CREATE INDEX ix_auth_sessions_user_active ON auth_sessions(user_id, expires_at) WHERE revoked_at IS NULL;
      CREATE INDEX ix_auth_sessions_active_expiry ON auth_sessions(expires_at) WHERE revoked_at IS NULL;
      CREATE TABLE refresh_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id uuid NOT NULL REFERENCES auth_sessions(id) ON DELETE CASCADE,
        token_hash char(64) NOT NULL UNIQUE,
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz,
        revoked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_refresh_tokens_expiry CHECK (expires_at > created_at)
      );
      CREATE INDEX ix_refresh_tokens_session ON refresh_tokens(session_id);

      CREATE TABLE audit_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_user_id uuid,
        event_type varchar(120) NOT NULL,
        resource_type varchar(80) NOT NULL,
        resource_id varchar(120),
        request_id uuid,
        source varchar(40) NOT NULL,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_audit_event_metadata_object CHECK (jsonb_typeof(metadata) = 'object')
      );
      CREATE INDEX ix_audit_events_created_at ON audit_events(created_at DESC);
      CREATE INDEX ix_audit_events_actor_created_at ON audit_events(actor_user_id, created_at DESC);

      CREATE TABLE user_locations (
        user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        location geography(Point, 4326) NOT NULL,
        accuracy_meters numeric(8,2),
        captured_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_user_locations_accuracy CHECK (accuracy_meters IS NULL OR accuracy_meters >= 0)
      );
      CREATE INDEX ix_user_locations_geography ON user_locations USING GIST(location);
      CREATE INDEX ix_user_locations_captured_at ON user_locations(captured_at);

      CREATE TABLE currencies (
        code char(3) PRIMARY KEY,
        minor_unit smallint NOT NULL,
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_currency_code CHECK (code ~ '^[A-Z]{3}$'),
        CONSTRAINT ck_currency_minor_unit CHECK (minor_unit BETWEEN 0 AND 6)
      );
      INSERT INTO currencies (code, minor_unit) VALUES ('BRL', 2);

      CREATE TABLE service_areas (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(80) NOT NULL UNIQUE,
        name varchar(120) NOT NULL,
        country char(2) NOT NULL DEFAULT 'BR',
        state char(2) NOT NULL,
        city varchar(120) NOT NULL,
        boundary geometry(MultiPolygon, 4326) NOT NULL,
        active boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_service_area_boundary_valid CHECK (ST_IsValid(boundary))
      );
      CREATE INDEX ix_service_areas_boundary ON service_areas USING GIST(boundary);
      CREATE INDEX ix_service_areas_active ON service_areas(active) WHERE active;

      CREATE TABLE ledger_accounts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(40) NOT NULL UNIQUE,
        name varchar(160) NOT NULL,
        account_type ledger_account_type NOT NULL,
        currency char(3) NOT NULL REFERENCES currencies(code) ON DELETE RESTRICT,
        parent_account_id uuid REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_ledger_account_currency CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT ck_ledger_account_not_own_parent CHECK (parent_account_id IS NULL OR parent_account_id <> id)
      );
      CREATE INDEX ix_ledger_accounts_parent ON ledger_accounts(parent_account_id);

      CREATE TABLE ledger_transactions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        idempotency_key varchar(120) NOT NULL UNIQUE,
        currency char(3) NOT NULL REFERENCES currencies(code) ON DELETE RESTRICT,
        status ledger_transaction_status NOT NULL DEFAULT 'draft',
        description varchar(500),
        reversal_of_id uuid UNIQUE REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
        created_by_user_id uuid,
        posted_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_ledger_transaction_currency CHECK (currency ~ '^[A-Z]{3}$'),
        CONSTRAINT ck_ledger_transaction_not_self_reversal CHECK (reversal_of_id IS NULL OR reversal_of_id <> id),
        CONSTRAINT ck_ledger_transaction_posted_at CHECK ((status = 'posted') = (posted_at IS NOT NULL))
      );
      CREATE INDEX ix_ledger_transactions_status_created ON ledger_transactions(status, created_at);
      CREATE INDEX ix_ledger_transactions_reversal ON ledger_transactions(reversal_of_id) WHERE reversal_of_id IS NOT NULL;
      CREATE TABLE ledger_entries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        transaction_id uuid NOT NULL REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
        account_id uuid NOT NULL REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
        side ledger_entry_side NOT NULL,
        amount_minor bigint NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_ledger_entry_positive_amount CHECK (amount_minor > 0)
      );
      CREATE INDEX ix_ledger_entries_transaction ON ledger_entries(transaction_id);
      CREATE INDEX ix_ledger_entries_account_transaction ON ledger_entries(account_id, transaction_id);

      CREATE TABLE outbox_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        event_key varchar(160) NOT NULL UNIQUE,
        event_type varchar(120) NOT NULL,
        payload jsonb NOT NULL,
        available_at timestamptz NOT NULL DEFAULT now(),
        enqueued_at timestamptz,
        processed_at timestamptz,
        dead_lettered_at timestamptz,
        lease_token uuid,
        lease_expires_at timestamptz,
        attempts integer NOT NULL DEFAULT 0,
        last_error_code varchar(80),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_outbox_event_payload_object CHECK (jsonb_typeof(payload) = 'object'),
        CONSTRAINT ck_outbox_event_attempts CHECK (attempts >= 0),
        CONSTRAINT ck_outbox_event_lease_pair CHECK ((lease_token IS NULL) = (lease_expires_at IS NULL)),
        CONSTRAINT ck_outbox_event_terminal_state CHECK (NOT (processed_at IS NOT NULL AND dead_lettered_at IS NOT NULL))
      );
      CREATE INDEX ix_outbox_events_pending ON outbox_events(available_at, created_at, id)
        WHERE processed_at IS NULL AND enqueued_at IS NULL AND dead_lettered_at IS NULL;
      CREATE TABLE processed_queue_events (
        event_id uuid NOT NULL REFERENCES outbox_events(id) ON DELETE RESTRICT,
        consumer_name varchar(120) NOT NULL,
        processed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (event_id, consumer_name)
      );
      CREATE TABLE processed_queue_jobs (
        idempotency_key varchar(160) NOT NULL,
        consumer_name varchar(120) NOT NULL,
        processed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (idempotency_key, consumer_name)
      );

      CREATE FUNCTION movy_reject_audit_mutation() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'audit events are append-only' USING ERRCODE = '55000';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_audit_events_immutable
        BEFORE UPDATE OR DELETE ON audit_events
        FOR EACH ROW EXECUTE FUNCTION movy_reject_audit_mutation();

      CREATE FUNCTION movy_guard_outbox_event() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'outbox events are retained and cannot be deleted' USING ERRCODE = '55000';
        END IF;
        IF NEW.id IS DISTINCT FROM OLD.id
          OR NEW.event_key IS DISTINCT FROM OLD.event_key
          OR NEW.event_type IS DISTINCT FROM OLD.event_type
          OR NEW.payload IS DISTINCT FROM OLD.payload
          OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
          RAISE EXCEPTION 'outbox event identity and payload are immutable' USING ERRCODE = '55000';
        END IF;
        IF OLD.enqueued_at IS NOT NULL AND NEW.enqueued_at IS DISTINCT FROM OLD.enqueued_at THEN
          RAISE EXCEPTION 'outbox enqueue timestamp is immutable' USING ERRCODE = '55000';
        END IF;
        IF OLD.processed_at IS NOT NULL AND (
          NEW.processed_at IS DISTINCT FROM OLD.processed_at
          OR NEW.dead_lettered_at IS DISTINCT FROM OLD.dead_lettered_at
          OR NEW.attempts IS DISTINCT FROM OLD.attempts
          OR NEW.available_at IS DISTINCT FROM OLD.available_at
        ) THEN
          RAISE EXCEPTION 'processed outbox events are terminal' USING ERRCODE = '55000';
        END IF;
        IF OLD.dead_lettered_at IS NOT NULL AND (
          NEW.dead_lettered_at IS DISTINCT FROM OLD.dead_lettered_at
          OR NEW.attempts IS DISTINCT FROM OLD.attempts
          OR NEW.available_at IS DISTINCT FROM OLD.available_at
        ) THEN
          RAISE EXCEPTION 'dead-lettered outbox events are terminal' USING ERRCODE = '55000';
        END IF;
        IF NEW.attempts < OLD.attempts THEN
          RAISE EXCEPTION 'outbox attempt count cannot decrease' USING ERRCODE = '55000';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_outbox_event_guard
        BEFORE UPDATE OR DELETE ON outbox_events
        FOR EACH ROW EXECUTE FUNCTION movy_guard_outbox_event();

      CREATE FUNCTION movy_guard_ledger_transaction_mutation() RETURNS trigger AS $$
      BEGIN
        IF OLD.status = 'posted' THEN
          RAISE EXCEPTION 'posted ledger transactions are immutable' USING ERRCODE = '55000';
        END IF;
        IF TG_OP = 'DELETE' THEN
          RETURN OLD;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_ledger_transactions_immutable
        BEFORE UPDATE OR DELETE ON ledger_transactions
        FOR EACH ROW EXECUTE FUNCTION movy_guard_ledger_transaction_mutation();

      CREATE FUNCTION movy_guard_ledger_entry_mutation() RETURNS trigger AS $$
      DECLARE
        tx_id uuid;
        tx_status ledger_transaction_status;
        old_tx_status ledger_transaction_status;
        tx_currency char(3);
        account_currency char(3);
      BEGIN
        IF TG_OP = 'UPDATE' THEN
          SELECT status INTO old_tx_status FROM ledger_transactions WHERE id = OLD.transaction_id FOR UPDATE;
          IF old_tx_status = 'posted' THEN
            RAISE EXCEPTION 'entries of posted ledger transactions are immutable' USING ERRCODE = '55000';
          END IF;
        END IF;
        tx_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.transaction_id ELSE NEW.transaction_id END;
        SELECT status, currency INTO tx_status, tx_currency FROM ledger_transactions WHERE id = tx_id FOR UPDATE;
        IF tx_status = 'posted' THEN
          RAISE EXCEPTION 'entries of posted ledger transactions are immutable' USING ERRCODE = '55000';
        END IF;
        IF TG_OP <> 'DELETE' THEN
          SELECT currency INTO account_currency FROM ledger_accounts WHERE id = NEW.account_id FOR SHARE;
          IF account_currency IS DISTINCT FROM tx_currency THEN
            RAISE EXCEPTION 'ledger entry account currency must match transaction currency' USING ERRCODE = '23514';
          END IF;
          RETURN NEW;
        END IF;
        RETURN OLD;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_ledger_entries_guard
        BEFORE INSERT OR UPDATE OR DELETE ON ledger_entries
        FOR EACH ROW EXECUTE FUNCTION movy_guard_ledger_entry_mutation();

      CREATE FUNCTION movy_assert_ledger_transaction_balanced() RETURNS trigger AS $$
      DECLARE
        tx_id uuid;
        tx_status ledger_transaction_status;
        tx_currency char(3);
        reversal_id uuid;
        entry_count bigint;
        debit_total numeric;
        credit_total numeric;
      BEGIN
        IF TG_TABLE_NAME = 'ledger_transactions' THEN
          tx_id := COALESCE(NEW.id, OLD.id);
        ELSE
          tx_id := COALESCE(NEW.transaction_id, OLD.transaction_id);
        END IF;
        SELECT status, currency, reversal_of_id INTO tx_status, tx_currency, reversal_id
          FROM ledger_transactions WHERE id = tx_id;
        IF NOT FOUND OR tx_status <> 'posted' THEN
          RETURN NULL;
        END IF;
        PERFORM 1 FROM currencies WHERE code = tx_currency AND active = true FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'posted ledger transactions require an active currency' USING ERRCODE = '23514';
        END IF;
        PERFORM 1
          FROM ledger_accounts account
          INNER JOIN ledger_entries entry ON entry.account_id = account.id
          WHERE entry.transaction_id = tx_id
          ORDER BY account.id
          FOR SHARE OF account;
        SELECT count(*),
          COALESCE(sum(amount_minor) FILTER (WHERE side = 'debit'), 0),
          COALESCE(sum(amount_minor) FILTER (WHERE side = 'credit'), 0)
          INTO entry_count, debit_total, credit_total
          FROM ledger_entries WHERE transaction_id = tx_id;
        IF entry_count < 2 OR debit_total <> credit_total THEN
          RAISE EXCEPTION 'posted ledger transaction must contain at least two balanced entries' USING ERRCODE = '23514';
        END IF;
        IF EXISTS (
          SELECT 1
          FROM ledger_entries entry
          INNER JOIN ledger_accounts account ON account.id = entry.account_id
          WHERE entry.transaction_id = tx_id
            AND (account.currency <> tx_currency OR account.active = false)
        ) THEN
          RAISE EXCEPTION 'posted ledger entries require active accounts in the transaction currency' USING ERRCODE = '23514';
        END IF;
        IF reversal_id IS NOT NULL THEN
          IF NOT EXISTS (
            SELECT 1 FROM ledger_transactions original
            WHERE original.id = reversal_id AND original.status = 'posted' AND original.currency = tx_currency
          ) THEN
            RAISE EXCEPTION 'a reversal must reference a posted transaction in the same currency' USING ERRCODE = '23514';
          END IF;
          IF EXISTS (
            WITH original_lines AS (
              SELECT account_id,
                COALESCE(sum(amount_minor) FILTER (WHERE side = 'debit'), 0) AS debits,
                COALESCE(sum(amount_minor) FILTER (WHERE side = 'credit'), 0) AS credits
              FROM ledger_entries WHERE transaction_id = reversal_id GROUP BY account_id
            ), reversal_lines AS (
              SELECT account_id,
                COALESCE(sum(amount_minor) FILTER (WHERE side = 'credit'), 0) AS debits,
                COALESCE(sum(amount_minor) FILTER (WHERE side = 'debit'), 0) AS credits
              FROM ledger_entries WHERE transaction_id = tx_id GROUP BY account_id
            )
            SELECT 1 FROM original_lines
            FULL OUTER JOIN reversal_lines USING (account_id)
            WHERE COALESCE(original_lines.debits, 0) <> COALESCE(reversal_lines.debits, 0)
               OR COALESCE(original_lines.credits, 0) <> COALESCE(reversal_lines.credits, 0)
          ) THEN
            RAISE EXCEPTION 'reversal entries must exactly negate the original entries by account' USING ERRCODE = '23514';
          END IF;
        END IF;
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql;
      CREATE CONSTRAINT TRIGGER trg_ledger_transactions_balanced
        AFTER INSERT OR UPDATE ON ledger_transactions
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION movy_assert_ledger_transaction_balanced();
      CREATE CONSTRAINT TRIGGER trg_ledger_entries_balanced
        AFTER INSERT OR UPDATE OR DELETE ON ledger_entries
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION movy_assert_ledger_transaction_balanced();

      CREATE FUNCTION movy_guard_ledger_account_update() RETURNS trigger AS $$
      BEGIN
        IF (NEW.code IS DISTINCT FROM OLD.code
            OR NEW.name IS DISTINCT FROM OLD.name
            OR NEW.account_type IS DISTINCT FROM OLD.account_type
            OR NEW.currency IS DISTINCT FROM OLD.currency
            OR NEW.parent_account_id IS DISTINCT FROM OLD.parent_account_id)
          AND EXISTS (
            SELECT 1 FROM ledger_entries entry
            INNER JOIN ledger_transactions ledger_tx ON ledger_tx.id = entry.transaction_id
            WHERE entry.account_id = OLD.id AND ledger_tx.status = 'posted'
          ) THEN
          RAISE EXCEPTION 'posted ledger account definition is immutable' USING ERRCODE = '55000';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_ledger_accounts_immutable_classification
        BEFORE UPDATE ON ledger_accounts
        FOR EACH ROW EXECUTE FUNCTION movy_guard_ledger_account_update();

      CREATE FUNCTION movy_guard_currency_definition_update() RETURNS trigger AS $$
      BEGIN
        IF NEW.code IS DISTINCT FROM OLD.code THEN
          RAISE EXCEPTION 'currency codes are immutable' USING ERRCODE = '55000';
        END IF;
        IF NEW.minor_unit IS DISTINCT FROM OLD.minor_unit
          AND (EXISTS (SELECT 1 FROM ledger_accounts WHERE currency = OLD.code)
            OR EXISTS (SELECT 1 FROM ledger_transactions WHERE currency = OLD.code)) THEN
          RAISE EXCEPTION 'currency minor unit is immutable after ledger references exist' USING ERRCODE = '55000';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_currency_definition_immutable
        BEFORE UPDATE ON currencies
        FOR EACH ROW EXECUTE FUNCTION movy_guard_currency_definition_update();

      INSERT INTO roles (code, name) VALUES
        ('passenger', 'Passageiro'),
        ('driver', 'Motorista'),
        ('operator', 'Operador'),
        ('support_agent', 'Atendimento'),
        ('platform_admin', 'Administração da plataforma');
      INSERT INTO permissions (code, description) VALUES
        ('profile:read:self', 'Ler o próprio perfil'),
        ('profile:update:self', 'Atualizar o próprio perfil'),
        ('users:read:any', 'Consultar perfis de usuários'),
        ('users:manage', 'Gerenciar contas de usuários'),
        ('roles:manage', 'Gerenciar papéis e permissões'),
        ('audit:read', 'Consultar eventos de auditoria');
      INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id
      FROM roles r CROSS JOIN permissions p
      WHERE (r.code IN ('passenger', 'driver', 'operator') AND p.code IN ('profile:read:self', 'profile:update:self'))
        OR (r.code = 'support_agent' AND p.code = 'users:read:any')
        OR r.code = 'platform_admin';
    `);
  }

  async down(): Promise<void> {
    throw new Error('MOVY schema migrations are forward-only. Create a reviewed compensating migration instead of dropping data.');
  }
}
