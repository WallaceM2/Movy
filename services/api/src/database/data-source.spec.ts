import { createAppDataSource } from './data-source.js';

describe('migration data source configuration', () => {
  it('rejects a conflicting TLS URL before creating a data source or connecting', () => {
    expect(() => createAppDataSource(
      'postgresql://movy_test:synthetic-secret@127.0.0.1:5432/movy_test?sslmode=no-verify',
    )).toThrow(/SSL\/TLS query parameters are not allowed/);
  });
});
