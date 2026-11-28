import { BadRequestException, ConflictException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { ProfileKind } from '../database/entities.js';
import { DriverService } from './driver.service.js';

describe('DriverService', () => {
  const createdAt = new Date('2026-11-28T10:00:00.000Z');
  let profileRow: { id: string; display_name: string; created_at: Date };
  let existingRows: Array<{ id: string }>;
  let selectedRows: Array<{ id: string; display_name: string; created_at: Date }>;
  let createdRows: Array<{ id: string; display_name: string; created_at: Date }>;
  let updatedRows: Array<{ id: string; display_name: string; created_at: Date }>;
  let updatedAtColumnExists: boolean;
  let managerQuery: jest.Mock<(sql: string, parameters?: unknown[]) => Promise<unknown[]>>;
  let dataSourceQuery: jest.Mock<(sql: string, parameters?: unknown[]) => Promise<unknown[]>>;
  let manager: { query: typeof managerQuery };
  let dataSource: {
    query: typeof dataSourceQuery;
    transaction: jest.Mock<(work: (transactionManager: EntityManager) => Promise<unknown>) => Promise<unknown>>;
  };
  let audit: { record: jest.Mock<(...args: unknown[]) => Promise<void>> };
  let service: DriverService;

  beforeEach(() => {
    profileRow = { id: 'driver-profile-uuid', display_name: 'Driver Test', created_at: createdAt };
    existingRows = [];
    selectedRows = [];
    createdRows = [profileRow];
    updatedRows = [{ ...profileRow, display_name: 'Updated Driver' }];
    updatedAtColumnExists = false;
    managerQuery = jest.fn(async (sql) => {
      if (sql.includes('SELECT id FROM user_profiles')) return existingRows;
      if (sql.includes('INSERT INTO user_profiles')) return createdRows;
      if (sql.includes("attname = 'updated_at'")) return [{ exists: updatedAtColumnExists }];
      if (sql.includes('UPDATE user_profiles')) return updatedRows;
      return [];
    });
    dataSourceQuery = jest.fn(async () => selectedRows);
    manager = { query: managerQuery };
    dataSource = {
      query: dataSourceQuery,
      transaction: jest.fn(async (work) => work(manager as unknown as EntityManager)),
    };
    audit = { record: jest.fn(async () => undefined) };
    service = new DriverService(dataSource as unknown as DataSource, audit as unknown as AuditService);
  });

  it('reads only the Driver profile belonging to the authenticated account', async () => {
    selectedRows = [profileRow];
    await expect(service.getOwnProfile('authenticated-driver-uuid')).resolves.toEqual({
      id: profileRow.id,
      displayName: profileRow.display_name,
      createdAt,
    });
    expect(dataSourceQuery).toHaveBeenCalledWith(expect.stringContaining('profile_kind = $2'), [
      'authenticated-driver-uuid',
      ProfileKind.Driver,
    ]);
  });

  it('returns not found when the authenticated account has no Driver profile', async () => {
    await expect(service.getOwnProfile('authenticated-driver-uuid')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates a Driver profile and minimal audit event in the same transaction', async () => {
    await expect(service.initializeOwnProfile('authenticated-driver-uuid', '  Driver Test  ', 'request-uuid'))
      .resolves.toMatchObject({ id: profileRow.id, displayName: 'Driver Test', createdAt });
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO user_profiles'), [
      'authenticated-driver-uuid',
      ProfileKind.Driver,
      'Driver Test',
    ]);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({
      actorUserId: 'authenticated-driver-uuid',
      eventType: 'driver.profile.created.v1',
      resourceType: 'driver_profile',
      resourceId: profileRow.id,
      requestId: 'request-uuid',
      source: 'api',
      metadata: { operation: 'created' },
    }), manager);
    expect(JSON.stringify(audit.record.mock.calls[0]?.[0])).not.toContain('Driver Test');
  });

  it('refuses to replace an existing profile of any kind for the same account', async () => {
    existingRows = [{ id: 'existing-profile' }];
    await expect(service.initializeOwnProfile('authenticated-driver-uuid', 'Driver Test', 'request-uuid'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(managerQuery).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO user_profiles'), expect.anything());
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('maps a concurrent unique account/profile conflict to HTTP conflict', async () => {
    managerQuery.mockImplementationOnce(async () => []).mockImplementationOnce(async () => {
      throw new QueryFailedError('insert', [], Object.assign(new Error('duplicate key'), { code: '23505' }));
    });
    await expect(service.initializeOwnProfile('authenticated-driver-uuid', 'Driver Test', 'request-uuid'))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('updates only the authenticated Driver profile and audits the field, not its value', async () => {
    updatedAtColumnExists = true;
    await expect(service.updateOwnProfile('authenticated-driver-uuid', 'Updated Driver', 'request-uuid'))
      .resolves.toMatchObject({ id: profileRow.id, displayName: 'Updated Driver', createdAt });
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('profile_kind = $2'), [
      'authenticated-driver-uuid',
      ProfileKind.Driver,
      'Updated Driver',
    ]);
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining("attname = 'updated_at'"));
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('updated_at = now()'), [
      'authenticated-driver-uuid',
      ProfileKind.Driver,
      'Updated Driver',
    ]);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({
      eventType: 'driver.profile.updated.v1',
      actorUserId: 'authenticated-driver-uuid',
      metadata: { operation: 'updated', field: 'displayName' },
    }), manager);
    expect(JSON.stringify(audit.record.mock.calls[0]?.[0])).not.toContain('Updated Driver');
  });

  it('supports the base schema without updated_at and returns not found for a missing Driver profile', async () => {
    updatedRows = [];
    await expect(service.updateOwnProfile('authenticated-driver-uuid', 'Updated Driver', 'request-uuid'))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('SET display_name = $3\n'), [
      'authenticated-driver-uuid',
      ProfileKind.Driver,
      'Updated Driver',
    ]);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects missing identity and invalid names before writing', async () => {
    await expect(service.getOwnProfile(undefined)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.initializeOwnProfile(undefined, 'Driver Test', 'request-uuid'))
      .rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.updateOwnProfile('authenticated-driver-uuid', '   ', 'request-uuid'))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateOwnProfile('authenticated-driver-uuid', 'x'.repeat(121), 'request-uuid'))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateOwnProfile('authenticated-driver-uuid', 'bad\nname', 'request-uuid'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(managerQuery).not.toHaveBeenCalled();
  });

  it('propagates audit failures so the profile transaction rolls back', async () => {
    audit.record.mockRejectedValueOnce(new Error('synthetic audit failure'));
    await expect(service.initializeOwnProfile('authenticated-driver-uuid', 'Driver Test', 'request-uuid'))
      .rejects.toThrow('synthetic audit failure');
  });
});
