import argon2 from 'argon2';
import bcrypt from 'bcryptjs';

/**
 * Hash a plaintext password using Argon2id (preferred) with safe memory/time parameters.
 */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456, // 19 MiB (OWASP recommended minimum)
    timeCost: 2,
    parallelism: 1
  });
}

/**
 * Verify a plaintext password against either an Argon2id or bcrypt hash.
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (!hash) return false;
  if (hash.startsWith('$argon2')) {
    return argon2.verify(hash, password);
  }
  if (hash.startsWith('$2a$') || hash.startsWith('$2b$') || hash.startsWith('$2y$')) {
    return bcrypt.compare(password, hash);
  }
  return false;
}
