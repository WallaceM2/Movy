import { PasswordHasherService } from './password-hasher.service.js';

describe('PasswordHasherService', () => {
  const service = new PasswordHasherService();

  it('stores Argon2id hashes and verifies matching credentials', async () => {
    const hash = await service.hash('MOVY test passphrase 92!');
    expect(hash).toMatch(/^\$argon2id\$/);
    await expect(service.verify(hash, 'MOVY test passphrase 92!')).resolves.toBe(true);
    await expect(service.verify(hash, 'incorrect value')).resolves.toBe(false);
  });

  it('uses a timing hash for unknown accounts and rejects them', async () => {
    await expect(service.verify(undefined, 'incorrect value')).resolves.toBe(false);
  });
});
