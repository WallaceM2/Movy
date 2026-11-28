import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { jest } from '@jest/globals';
import { DataSource } from 'typeorm';
import { DriverRoleGuard } from './driver-role.guard.js';

function contextFor(userId?: string): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => ({ user: userId ? { userId, sessionId: 'session-1' } : undefined }),
    }),
  } as unknown as ExecutionContext;
}

describe('DriverRoleGuard', () => {
  const query = jest.fn<(sql: string, params: unknown[]) => Promise<unknown[]>>();
  const dataSource = { query } as unknown as DataSource;
  const guard = new DriverRoleGuard(dataSource);

  beforeEach(() => query.mockResolvedValue([{ has_driver_role: true, has_passenger_role: false }]));

  it('requires an authenticated user identity', async () => {
    await expect(guard.canActivate(contextFor())).rejects.toBeInstanceOf(UnauthorizedException);
    expect(query).not.toHaveBeenCalled();
  });

  it('allows an active Driver role and checks the session owner identity', async () => {
    await expect(guard.canActivate(contextFor('driver-user'))).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("r.code = 'driver'"), ['driver-user']);
  });

  it('rejects accounts without Driver role and accounts that also have Passenger role', async () => {
    query.mockResolvedValueOnce([{ has_driver_role: false, has_passenger_role: true }]);
    await expect(guard.canActivate(contextFor('passenger-user'))).rejects.toBeInstanceOf(ForbiddenException);

    query.mockResolvedValueOnce([{ has_driver_role: true, has_passenger_role: true }]);
    await expect(guard.canActivate(contextFor('dual-role-user'))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
