import {
  AuditEventEntity,
  AuthSessionEntity,
  CurrencyEntity,
  LedgerAccountEntity,
  LedgerEntryEntity,
  LedgerTransactionEntity,
  OutboxEventEntity,
  PermissionEntity,
  ProcessedQueueEventEntity,
  ProcessedQueueJobEntity,
  RefreshTokenEntity,
  RoleEntity,
  RolePermissionEntity,
  ServiceAreaEntity,
  UserEntity,
  UserLocationEntity,
  UserProfileEntity,
  UserRoleEntity,
} from './entities.js';
import { InitialPlatformFoundation1795564800000 } from './migrations/1795564800000-InitialPlatformFoundation.js';
import { OutboxQueueReconciliation1795651200000 } from './migrations/1795651200000-OutboxQueueReconciliation.js';
import { DriverVehicles1795824000000 } from './migrations/1795824000000-DriverVehicles.js';

export const DATABASE_ENTITIES = [
  UserEntity,
  UserProfileEntity,
  RoleEntity,
  PermissionEntity,
  UserRoleEntity,
  RolePermissionEntity,
  AuthSessionEntity,
  RefreshTokenEntity,
  AuditEventEntity,
  CurrencyEntity,
  UserLocationEntity,
  ServiceAreaEntity,
  LedgerAccountEntity,
  LedgerTransactionEntity,
  LedgerEntryEntity,
  OutboxEventEntity,
  ProcessedQueueEventEntity,
  ProcessedQueueJobEntity,
];

export const DATABASE_MIGRATIONS = [
  InitialPlatformFoundation1795564800000,
  OutboxQueueReconciliation1795651200000,
  DriverVehicles1795824000000,
];
