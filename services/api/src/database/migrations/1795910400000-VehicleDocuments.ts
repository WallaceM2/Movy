import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Additive catalog, version, upload-intent, and scan-history foundation for Cycle 04B. */
export class VehicleDocuments1795910400000 implements MigrationInterface {
  name = 'VehicleDocuments1795910400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE vehicle_document_types (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(80) NOT NULL UNIQUE,
        display_name varchar(160) NOT NULL,
        description varchar(500),
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_vehicle_document_types_code CHECK (code ~ '^[a-z][a-z0-9_]{1,79}$'),
        CONSTRAINT ck_vehicle_document_types_display_name CHECK (display_name = btrim(display_name) AND display_name <> '')
      )
    `);

    await queryRunner.query(`
      CREATE TABLE vehicle_documents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        vehicle_id uuid NOT NULL REFERENCES driver_vehicles(id) ON DELETE RESTRICT,
        document_type_id uuid NOT NULL REFERENCES vehicle_document_types(id) ON DELETE RESTRICT,
        current_version_id uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_vehicle_documents_vehicle_type UNIQUE (vehicle_id, document_type_id),
        CONSTRAINT uq_vehicle_documents_id_vehicle UNIQUE (id, vehicle_id)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE vehicle_document_upload_intents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        document_id uuid NOT NULL REFERENCES vehicle_documents(id) ON DELETE RESTRICT,
        actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        idempotency_key varchar(128) NOT NULL,
        request_hash char(64) NOT NULL,
        private_object_key uuid NOT NULL UNIQUE,
        expected_size_bytes integer NOT NULL,
        expected_sha256 char(64) NOT NULL,
        declared_content_type varchar(100) NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'created',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_vehicle_document_upload_actor_key UNIQUE (actor_user_id, idempotency_key),
        CONSTRAINT uq_vehicle_document_upload_id_object UNIQUE (id, private_object_key),
        CONSTRAINT uq_vehicle_document_upload_identity UNIQUE (id, document_id, actor_user_id, private_object_key),
        CONSTRAINT ck_vehicle_document_upload_idempotency CHECK (length(idempotency_key) BETWEEN 1 AND 128),
        CONSTRAINT ck_vehicle_document_upload_request_hash CHECK (request_hash ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_vehicle_document_upload_expected_sha CHECK (expected_sha256 ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_vehicle_document_upload_size CHECK (expected_size_bytes BETWEEN 1 AND 10485760),
        CONSTRAINT ck_vehicle_document_upload_mime CHECK (declared_content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
        CONSTRAINT ck_vehicle_document_upload_status CHECK (status IN ('created', 'receiving', 'quarantined', 'available', 'infected', 'failed'))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE vehicle_document_versions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        document_id uuid NOT NULL REFERENCES vehicle_documents(id) ON DELETE RESTRICT,
        upload_intent_id uuid NOT NULL UNIQUE,
        private_object_key uuid NOT NULL UNIQUE,
        version_number integer NOT NULL,
        content_type varchar(100) NOT NULL,
        size_bytes integer NOT NULL,
        sha256 char(64) NOT NULL,
        uploaded_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_vehicle_document_versions_number UNIQUE (document_id, version_number),
        CONSTRAINT uq_vehicle_document_versions_id_hash UNIQUE (id, sha256),
        CONSTRAINT uq_vehicle_document_versions_id_document UNIQUE (id, document_id),
        CONSTRAINT fk_vehicle_document_versions_intent_identity
          FOREIGN KEY (upload_intent_id, document_id, uploaded_by_user_id, private_object_key)
          REFERENCES vehicle_document_upload_intents(id, document_id, actor_user_id, private_object_key) ON DELETE RESTRICT,
        CONSTRAINT ck_vehicle_document_versions_number CHECK (version_number > 0),
        CONSTRAINT ck_vehicle_document_versions_size CHECK (size_bytes BETWEEN 1 AND 10485760),
        CONSTRAINT ck_vehicle_document_versions_mime CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
        CONSTRAINT ck_vehicle_document_versions_sha CHECK (sha256 ~ '^[0-9a-f]{64}$')
      )
    `);

    await queryRunner.query(`
      ALTER TABLE vehicle_documents
      ADD CONSTRAINT fk_vehicle_documents_current_version
      FOREIGN KEY (current_version_id, id)
      REFERENCES vehicle_document_versions(id, document_id) ON DELETE RESTRICT
    `);
    await queryRunner.query(`
      CREATE TABLE vehicle_document_scan_results (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        version_id uuid NOT NULL,
        scanned_sha256 char(64) NOT NULL,
        scanner_name varchar(120) NOT NULL,
        scanner_version varchar(120) NOT NULL,
        verdict varchar(16) NOT NULL,
        completed_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_vehicle_document_scan_exact_bytes
          FOREIGN KEY (version_id, scanned_sha256)
          REFERENCES vehicle_document_versions(id, sha256) ON DELETE RESTRICT,
        CONSTRAINT ck_vehicle_document_scan_verdict CHECK (verdict IN ('clean', 'infected')),
        CONSTRAINT ck_vehicle_document_scan_scanner CHECK (
          scanner_name = btrim(scanner_name) AND scanner_name <> ''
          AND scanner_version = btrim(scanner_version) AND scanner_version <> ''
        )
      )
    `);

    await queryRunner.query(`
      CREATE INDEX ix_vehicle_documents_vehicle_created
      ON vehicle_documents(vehicle_id, created_at DESC, id DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX ix_vehicle_document_versions_document_number
      ON vehicle_document_versions(document_id, version_number DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX ix_vehicle_document_upload_pending
      ON vehicle_document_upload_intents(status, created_at, id)
      WHERE status IN ('created', 'receiving', 'quarantined')
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_vehicle_document_one_pending_upload
      ON vehicle_document_upload_intents(document_id)
      WHERE status IN ('created', 'receiving', 'quarantined')
    `);
    await queryRunner.query(`
      CREATE INDEX ix_vehicle_document_scan_version_completed
      ON vehicle_document_scan_results(version_id, completed_at DESC, id DESC)
    `);

    await queryRunner.query(`
      CREATE FUNCTION movy_guard_vehicle_document_version() RETURNS trigger AS $$
      DECLARE
        intent vehicle_document_upload_intents%ROWTYPE;
      BEGIN
        IF TG_OP <> 'INSERT' THEN
          RAISE EXCEPTION 'vehicle document versions are immutable'
            USING ERRCODE = '55000';
        END IF;
        SELECT * INTO intent FROM vehicle_document_upload_intents
        WHERE id = NEW.upload_intent_id FOR UPDATE;
        IF NOT FOUND OR intent.status <> 'receiving'
          OR intent.document_id IS DISTINCT FROM NEW.document_id
          OR intent.actor_user_id IS DISTINCT FROM NEW.uploaded_by_user_id
          OR intent.private_object_key IS DISTINCT FROM NEW.private_object_key
          OR intent.expected_size_bytes IS DISTINCT FROM NEW.size_bytes
          OR intent.expected_sha256 IS DISTINCT FROM NEW.sha256
          OR intent.declared_content_type IS DISTINCT FROM NEW.content_type THEN
          RAISE EXCEPTION 'vehicle document version does not match its receiving upload intent'
            USING ERRCODE = '23514', CONSTRAINT = 'ck_vehicle_document_version_intent_match';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      CREATE FUNCTION movy_reject_vehicle_document_history_mutation() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'vehicle document scan results are immutable'
          USING ERRCODE = '55000';
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_vehicle_document_versions_immutable
      BEFORE INSERT OR UPDATE OR DELETE ON vehicle_document_versions
      FOR EACH ROW EXECUTE FUNCTION movy_guard_vehicle_document_version()
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_vehicle_document_scan_results_immutable
      BEFORE UPDATE OR DELETE ON vehicle_document_scan_results
      FOR EACH ROW EXECUTE FUNCTION movy_reject_vehicle_document_history_mutation()
    `);

    await queryRunner.query(`
      CREATE FUNCTION movy_guard_vehicle_document_scan_result() RETURNS trigger AS $$
      DECLARE
        upload_status varchar(24);
      BEGIN
        IF TG_OP <> 'INSERT' THEN
          RAISE EXCEPTION 'vehicle document scan results are immutable'
            USING ERRCODE = '55000';
        END IF;
        SELECT intent.status INTO upload_status
        FROM vehicle_document_versions version
        INNER JOIN vehicle_document_upload_intents intent ON intent.id = version.upload_intent_id
        WHERE version.id = NEW.version_id AND version.sha256 = NEW.scanned_sha256
        FOR UPDATE OF intent;
        IF upload_status IS DISTINCT FROM 'quarantined' THEN
          RAISE EXCEPTION 'only a quarantined version may receive a scan result'
            USING ERRCODE = '23514', CONSTRAINT = 'ck_vehicle_document_scan_quarantined';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      DROP TRIGGER trg_vehicle_document_scan_results_immutable ON vehicle_document_scan_results
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_vehicle_document_scan_results_immutable
      BEFORE INSERT OR UPDATE OR DELETE ON vehicle_document_scan_results
      FOR EACH ROW EXECUTE FUNCTION movy_guard_vehicle_document_scan_result()
    `);

    await queryRunner.query(`
      CREATE FUNCTION movy_guard_vehicle_document() RETURNS trigger AS $$
      DECLARE
        old_number integer;
        new_number integer;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'vehicle document history is preserved'
            USING ERRCODE = '55000';
        END IF;
        IF TG_OP = 'UPDATE' THEN
          IF NEW.id IS DISTINCT FROM OLD.id
            OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id
            OR NEW.document_type_id IS DISTINCT FROM OLD.document_type_id
            OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'vehicle document identity is immutable'
              USING ERRCODE = '55000';
          END IF;
          IF NEW.current_version_id IS DISTINCT FROM OLD.current_version_id THEN
            IF OLD.current_version_id IS NOT NULL AND NEW.current_version_id IS NULL THEN
              RAISE EXCEPTION 'current vehicle document version cannot be cleared'
                USING ERRCODE = '55000';
            END IF;
            SELECT version_number INTO new_number
            FROM vehicle_document_versions
            WHERE id = NEW.current_version_id AND document_id = NEW.id;
            IF new_number IS NULL OR NOT EXISTS (
              SELECT 1 FROM vehicle_document_scan_results
              WHERE version_id = NEW.current_version_id AND verdict = 'clean'
            ) THEN
              RAISE EXCEPTION 'current vehicle document version must have a clean scan result'
                USING ERRCODE = '23514', CONSTRAINT = 'ck_vehicle_documents_current_clean';
            END IF;
            IF OLD.current_version_id IS NOT NULL THEN
              SELECT version_number INTO old_number
              FROM vehicle_document_versions WHERE id = OLD.current_version_id AND document_id = OLD.id;
              IF new_number <= old_number THEN
                RAISE EXCEPTION 'current vehicle document version must advance monotonically'
                  USING ERRCODE = '55000';
              END IF;
            END IF;
          END IF;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_vehicle_documents_guard
      BEFORE UPDATE OR DELETE ON vehicle_documents
      FOR EACH ROW EXECUTE FUNCTION movy_guard_vehicle_document()
    `);

    await queryRunner.query(`
      CREATE FUNCTION movy_guard_vehicle_document_upload_intent() RETURNS trigger AS $$
      DECLARE
        scan_verdict varchar(16);
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'vehicle document upload history is preserved'
            USING ERRCODE = '55000';
        END IF;
        IF NEW.id IS DISTINCT FROM OLD.id
          OR NEW.document_id IS DISTINCT FROM OLD.document_id
          OR NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id
          OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
          OR NEW.request_hash IS DISTINCT FROM OLD.request_hash
          OR NEW.private_object_key IS DISTINCT FROM OLD.private_object_key
          OR NEW.expected_size_bytes IS DISTINCT FROM OLD.expected_size_bytes
          OR NEW.expected_sha256 IS DISTINCT FROM OLD.expected_sha256
          OR NEW.declared_content_type IS DISTINCT FROM OLD.declared_content_type
          OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
          RAISE EXCEPTION 'vehicle document upload intent identity is immutable'
            USING ERRCODE = '55000';
        END IF;
        IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
          (OLD.status = 'created' AND NEW.status IN ('receiving', 'failed'))
          OR (OLD.status = 'receiving' AND NEW.status IN ('created', 'quarantined', 'failed'))
          OR (OLD.status = 'quarantined' AND NEW.status IN ('available', 'infected', 'failed'))
        ) THEN
          RAISE EXCEPTION 'invalid vehicle document upload state transition'
            USING ERRCODE = '55000', CONSTRAINT = 'ck_vehicle_document_upload_transition';
        END IF;
        IF NEW.status = 'quarantined' AND NOT EXISTS (
          SELECT 1 FROM vehicle_document_versions WHERE upload_intent_id = NEW.id
        ) THEN
          RAISE EXCEPTION 'quarantined upload requires an immutable stored version'
            USING ERRCODE = '23514', CONSTRAINT = 'ck_vehicle_document_upload_version';
        END IF;
        IF NEW.status IN ('available', 'infected') THEN
          SELECT verdict INTO scan_verdict
          FROM vehicle_document_scan_results scan
          INNER JOIN vehicle_document_versions version ON version.id = scan.version_id
          WHERE version.upload_intent_id = NEW.id
          ORDER BY scan.completed_at DESC, scan.id DESC
          LIMIT 1;
          IF scan_verdict IS DISTINCT FROM (CASE WHEN NEW.status = 'available' THEN 'clean' ELSE 'infected' END) THEN
            RAISE EXCEPTION 'terminal upload state requires a matching immutable scan result'
              USING ERRCODE = '23514', CONSTRAINT = 'ck_vehicle_document_upload_scan_state';
          END IF;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_vehicle_document_upload_intents_guard
      BEFORE UPDATE OR DELETE ON vehicle_document_upload_intents
      FOR EACH ROW EXECUTE FUNCTION movy_guard_vehicle_document_upload_intent()
    `);

    await queryRunner.query(`
      INSERT INTO permissions (code, description) VALUES
        ('driver:vehicle-documents:read:self', 'Ler os próprios documentos de veículos'),
        ('driver:vehicle-documents:write:self', 'Enviar e substituir os próprios documentos de veículos')
      ON CONFLICT (code) DO NOTHING
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id
      FROM roles r CROSS JOIN permissions p
      WHERE r.code = 'driver'
        AND p.code IN ('driver:vehicle-documents:read:self', 'driver:vehicle-documents:write:self')
      ON CONFLICT (role_id, permission_id) DO NOTHING
    `);
  }

  async down(): Promise<void> {
    throw new Error('MOVY document history is forward-only. Create a reviewed compensating migration instead of deleting document history.');
  }
}
