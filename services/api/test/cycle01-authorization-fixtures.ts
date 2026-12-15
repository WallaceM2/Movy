export type Cycle01FixtureQuery = (sql: string, parameters?: unknown[]) => Promise<unknown>;

export interface Cycle01SyntheticUser {
  id: string;
  email: string;
  passwordHash: string;
}

interface ResidualFixtureCounts {
  users: number | string;
  profiles: number | string;
  sessions: number | string;
  user_roles: number | string;
}

export async function insertTrackedSyntheticUser(
  query: Cycle01FixtureQuery,
  insertedUserIds: string[],
  user: Cycle01SyntheticUser,
): Promise<void> {
  const rows = await query(
    'INSERT INTO public.users (id, email, password_hash, status) VALUES ($1::uuid, $2, $3, \'active\') RETURNING id::text AS id',
    [user.id, user.email, user.passwordHash],
  ) as Array<{ id: string }>;

  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.id !== user.id) {
    throw new Error('Cycle 01 fixture user INSERT did not confirm the requested UUID.');
  }

  // Teardown may delete only rows whose INSERT was confirmed by PostgreSQL.
  insertedUserIds.push(rows[0].id);
}

export async function cleanupTrackedSyntheticUsers(
  query: Cycle01FixtureQuery,
  insertedUserIds: readonly string[],
): Promise<void> {
  const confirmedIds = [...new Set(insertedUserIds)];
  if (confirmedIds.length === 0) return;

  await query('DELETE FROM public.users WHERE id = ANY($1::uuid[])', [confirmedIds]);
  const residualRows = await query(
    'SELECT (SELECT count(*) FROM public.users WHERE id = ANY($1::uuid[]))::int AS users, (SELECT count(*) FROM public.user_profiles WHERE user_id = ANY($1::uuid[]))::int AS profiles, (SELECT count(*) FROM public.auth_sessions WHERE user_id = ANY($1::uuid[]))::int AS sessions, (SELECT count(*) FROM public.user_roles WHERE user_id = ANY($1::uuid[]))::int AS user_roles',
    [confirmedIds],
  ) as ResidualFixtureCounts[];
  const residuals = residualRows[0];
  if (!residuals || Object.values(residuals).some((count) => Number(count) !== 0)) {
    throw new Error('Cycle 01 harness cleanup left synthetic database fixtures behind.');
  }
}
