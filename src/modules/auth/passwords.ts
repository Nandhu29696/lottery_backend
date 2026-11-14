import { createHash, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';

/**
 * Legacy password formats:
 *  - admin  : unsalted MD5 hex (PHP md5()) — weak, kept read-only until the
 *             business approves rehashing (ADMIN_PASSWORD_REHASH_ON_LOGIN)
 *  - agents : bcrypt "$2y$…" from PHP password_hash(); bcryptjs verifies $2y$ directly
 */

export function verifyMd5(password: string, storedHex: string): boolean {
  const computed = Buffer.from(createHash('md5').update(password).digest('hex'), 'utf8');
  const stored = Buffer.from(storedHex.trim().toLowerCase(), 'utf8');
  return computed.length === stored.length && timingSafeEqual(computed, stored);
}

export function verifyBcrypt(password: string, storedHash: string): Promise<boolean> {
  if (!/^\$2[abxy]\$\d{2}\$/.test(storedHash)) return Promise.resolve(false);
  return bcrypt.compare(password, storedHash);
}

export function hashBcrypt(password: string, rounds: number): Promise<string> {
  return bcrypt.hash(password, rounds);
}

/** Constant-ish time dummy check so unknown usernames take as long as wrong passwords. */
const DUMMY_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8.Gk2ZVxzqJ6sX1C1JfY8l6o2PZ6pu';
export async function burnPasswordCheck(password: string): Promise<void> {
  await bcrypt.compare(password, DUMMY_HASH);
}
