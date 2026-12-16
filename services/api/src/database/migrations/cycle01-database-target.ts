export const CYCLE01_DATABASE_TARGET = Object.freeze({
  host: '127.0.0.1',
  port: 55433,
  database: 'movy_test',
  username: 'movy_test',
});

export function isCycle01CloneUuidV4(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
