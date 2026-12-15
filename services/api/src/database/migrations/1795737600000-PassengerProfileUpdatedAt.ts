import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PassengerProfileUpdatedAt1795737600000 implements MigrationInterface {
  name = 'PassengerProfileUpdatedAt1795737600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE user_profiles
      ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    void queryRunner;
    throw new Error('MOVY schema migrations are forward-only. Create a reviewed compensating migration instead of dropping schema state.');
  }
}
