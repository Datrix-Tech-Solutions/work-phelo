import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
export const CALENDAR_KEY_ENV = 'CALENDAR_TOKEN_ENCRYPTION_KEY';

/** AES-256-GCM for calendar tokens and the OAuth `state` value, so neither can be read or forged. */
@Injectable()
export class CalendarTokenCipher {
  /** True when a usable 32-byte key is set. */
  isConfigured(): boolean {
    return this.key() !== null;
  }

  /** What is wrong with the key, in words that carry no part of it. Null when it is usable. */
  problem(): string | null {
    const value = (process.env[CALENDAR_KEY_ENV] ?? '').trim();
    if (!value) return `${CALENDAR_KEY_ENV} is not set`;
    if (this.key()) return null;
    return `${CALENDAR_KEY_ENV} is set but is not a 32-byte key (use 64 hex characters, with no quotes)`;
  }

  encrypt(value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, this.requireKey(), iv);
    const encrypted = Buffer.concat([
      cipher.update(value, 'utf8'),
      cipher.final(),
    ]);
    return [iv, cipher.getAuthTag(), encrypted]
      .map((part) => part.toString('base64url'))
      .join('.');
  }

  /** Throws when the value was altered or written with another key. */
  decrypt(value: string): string {
    const [iv, tag, encrypted] = value
      .split('.')
      .map((part) => Buffer.from(part, 'base64url'));
    if (!iv || tag?.length !== 16 || !encrypted) {
      throw new Error('Invalid encrypted value');
    }
    const decipher = createDecipheriv(ALGORITHM, this.requireKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString('utf8');
  }

  private requireKey(): Buffer {
    const key = this.key();
    if (!key) throw new Error(`${CALENDAR_KEY_ENV} must be a 32-byte key`);
    return key;
  }

  private key(): Buffer | null {
    // A pasted secret often carries a trailing space or line break.
    const value = (process.env[CALENDAR_KEY_ENV] ?? '').trim();
    const key = /^[a-f0-9]{64}$/i.test(value)
      ? Buffer.from(value, 'hex')
      : Buffer.from(value, 'base64');
    return key.length === 32 ? key : null;
  }
}
