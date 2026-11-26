import { SetMetadata } from '@nestjs/common';

export const REQUIRED_PERMISSIONS = 'movy:required-permissions';

export const RequirePermissions = (...permissions: string[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);
