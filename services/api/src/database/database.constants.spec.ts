import { describe, expect, it } from '@jest/globals';
import { DATABASE_MIGRATIONS } from './database.constants.js';

describe('DATABASE_MIGRATIONS', () => {
  it('registers the reviewed five-migration history in chronological order', () => {
    expect(DATABASE_MIGRATIONS.map((migration) => migration.name ?? migration.constructor.name)).toEqual([
      'InitialPlatformFoundation1795564800000',
      'OutboxQueueReconciliation1795651200000',
      'PassengerProfileUpdatedAt1795737600000',
      'DriverVehicles1795824000000',
      'VehicleDocuments1795910400000',
    ]);
  });
});
