import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { argon2id, hash, verify, type HashOptions } from 'argon2';

const ARGON2_OPTIONS = {
  type: argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
  raw: false,
};

@Injectable()
export class PasswordHasherService {
  private readonly timingHash = hash(randomBytes(32).toString('base64url'), ARGON2_OPTIONS as HashOptions & { raw: false });

  hash(password: string): Promise<string> {
    return hash(password, ARGON2_OPTIONS as HashOptions & { raw: false });
  }

  async verify(encodedHash: string | null | undefined, password: string): Promise<boolean> {
    const hash = encodedHash ?? await this.timingHash;
    try {
      const matches = await verify(hash, password);
      return Boolean(encodedHash) && matches;
    } catch {
      return false;
    }
  }
}
