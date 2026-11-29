import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DriverVehicles1795824000000 implements MigrationInterface {
  name = 'DriverVehicles1795824000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE driver_vehicles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        driver_profile_id uuid NOT NULL REFERENCES user_profiles(id) ON DELETE RESTRICT,
        category varchar(16) NOT NULL,
        slot_number smallint NOT NULL,
        make varchar(100) NOT NULL,
        model varchar(120) NOT NULL,
        version varchar(120) NOT NULL,
        manufacture_year smallint NOT NULL,
        model_year smallint NOT NULL,
        color varchar(80) NOT NULL,
        plate varchar(20) NOT NULL,
        car_door_count smallint,
        car_seat_count smallint,
        car_air_conditioning boolean,
        motorcycle_displacement_cc integer,
        workflow_status varchar(24) NOT NULL DEFAULT 'draft',
        creation_idempotency_key varchar(128) NOT NULL,
        creation_request_hash char(64) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        removed_at timestamptz,
        removed_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT ck_driver_vehicles_category CHECK (category IN ('car', 'motorcycle')),
        CONSTRAINT ck_driver_vehicles_slot CHECK (slot_number BETWEEN 1 AND 3),
        CONSTRAINT ck_driver_vehicles_years CHECK (
          manufacture_year BETWEEN 1 AND 9999 AND model_year BETWEEN 1 AND 9999
        ),
        CONSTRAINT ck_driver_vehicles_car_door_count CHECK (car_door_count IS NULL OR car_door_count > 0),
        CONSTRAINT ck_driver_vehicles_car_seat_count CHECK (car_seat_count IS NULL OR car_seat_count > 0),
        CONSTRAINT ck_driver_vehicles_motorcycle_cc CHECK (
          motorcycle_displacement_cc IS NULL OR motorcycle_displacement_cc > 0
        ),
        CONSTRAINT ck_driver_vehicles_category_fields CHECK (
          (category = 'car' AND motorcycle_displacement_cc IS NULL)
          OR (category = 'motorcycle' AND car_door_count IS NULL
            AND car_seat_count IS NULL AND car_air_conditioning IS NULL)
        ),
        CONSTRAINT ck_driver_vehicles_draft_only CHECK (workflow_status = 'draft'),
        CONSTRAINT ck_driver_vehicles_idempotency_key CHECK (
          length(creation_idempotency_key) BETWEEN 1 AND 128
        ),
        CONSTRAINT ck_driver_vehicles_request_hash CHECK (creation_request_hash ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_driver_vehicles_removal_pair CHECK (
          (removed_at IS NULL) = (removed_by_user_id IS NULL)
        ),
        CONSTRAINT uq_driver_vehicles_profile_idempotency
          UNIQUE (driver_profile_id, creation_idempotency_key)
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_driver_vehicles_active_slot
      ON driver_vehicles (driver_profile_id, category, slot_number)
      WHERE removed_at IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX ix_driver_vehicles_profile_created
      ON driver_vehicles (driver_profile_id, created_at DESC, id DESC)
    `);

    await queryRunner.query(`
      CREATE FUNCTION movy_guard_driver_vehicle() RETURNS trigger AS $$
      DECLARE
        profile_kind_value profile_kind;
        owner_user_id uuid;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'driver vehicle history is preserved; use logical removal'
            USING ERRCODE = '55000';
        END IF;

        IF TG_OP = 'INSERT' THEN
          SELECT profile_kind, user_id INTO profile_kind_value, owner_user_id
          FROM user_profiles WHERE id = NEW.driver_profile_id;
          IF profile_kind_value IS DISTINCT FROM 'driver'::profile_kind THEN
            RAISE EXCEPTION 'driver vehicles require a Driver profile'
              USING ERRCODE = '23514', CONSTRAINT = 'ck_driver_vehicles_driver_profile';
          END IF;
        ELSE
          IF NEW.driver_profile_id IS DISTINCT FROM OLD.driver_profile_id
            OR NEW.category IS DISTINCT FROM OLD.category
            OR NEW.slot_number IS DISTINCT FROM OLD.slot_number
            OR NEW.creation_idempotency_key IS DISTINCT FROM OLD.creation_idempotency_key
            OR NEW.creation_request_hash IS DISTINCT FROM OLD.creation_request_hash
            OR NEW.created_at IS DISTINCT FROM OLD.created_at
            OR NEW.workflow_status IS DISTINCT FROM OLD.workflow_status THEN
            RAISE EXCEPTION 'driver vehicle ownership, category, slot, creation identity, and workflow status are immutable in Cycle 04A'
              USING ERRCODE = '55000';
          END IF;
          SELECT user_id INTO owner_user_id
          FROM user_profiles WHERE id = OLD.driver_profile_id AND profile_kind = 'driver';
          IF OLD.removed_at IS NOT NULL AND (
            NEW.removed_at IS DISTINCT FROM OLD.removed_at
            OR NEW.removed_by_user_id IS DISTINCT FROM OLD.removed_by_user_id
          ) THEN
            RAISE EXCEPTION 'driver vehicle removal is immutable'
              USING ERRCODE = '55000';
          END IF;
        END IF;

        IF NEW.removed_at IS NOT NULL AND NEW.removed_by_user_id IS DISTINCT FROM owner_user_id THEN
          RAISE EXCEPTION 'driver vehicle removal must be performed by its owner'
            USING ERRCODE = '23514', CONSTRAINT = 'ck_driver_vehicles_removal_owner';
        END IF;

        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_driver_vehicles_guard
      BEFORE INSERT OR UPDATE OR DELETE ON driver_vehicles
      FOR EACH ROW EXECUTE FUNCTION movy_guard_driver_vehicle()
    `);

    await queryRunner.query(`
      INSERT INTO permissions (code, description) VALUES
        ('driver:vehicles:read:self', 'Ler os próprios veículos'),
        ('driver:vehicles:create:self', 'Cadastrar os próprios veículos'),
        ('driver:vehicles:update:self', 'Atualizar os próprios veículos'),
        ('driver:vehicles:remove:self', 'Remover logicamente os próprios veículos')
      ON CONFLICT (code) DO NOTHING
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id
      FROM roles r CROSS JOIN permissions p
      WHERE r.code = 'driver'
        AND p.code IN (
          'driver:vehicles:read:self',
          'driver:vehicles:create:self',
          'driver:vehicles:update:self',
          'driver:vehicles:remove:self'
        )
      ON CONFLICT (role_id, permission_id) DO NOTHING
    `);
  }

  async down(): Promise<void> {
    throw new Error('MOVY schema migrations are forward-only. Create a reviewed compensating migration instead of deleting vehicle history.');
  }
}
