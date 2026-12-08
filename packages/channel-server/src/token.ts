import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type TokenInfo = { token: string; source: 'env' | 'file'; created: boolean; file: string };

/**
 * PINPOINT_TOKEN from the environment wins. Otherwise reuse ~/.pinpoint/token, creating it
 * (mode 0600) on first run so every local session shares one secret.
 */
export function loadOrCreateToken(home: string, env: NodeJS.ProcessEnv = process.env): TokenInfo {
  const file = path.join(home, 'token');
  const fromEnv = env.PINPOINT_TOKEN?.trim();
  if (fromEnv) {
    if (fromEnv.length < 16) throw new Error('PINPOINT_TOKEN must be at least 16 characters.');
    return { token: fromEnv, source: 'env', created: false, file };
  }
  try {
    const existing = readFileSync(file, 'utf8').trim();
    if (existing.length >= 16) return { token: existing, source: 'file', created: false, file };
  } catch {
    // first run
  }
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const token = randomBytes(32).toString('base64url');
  writeFileSync(file, `${token}\n`, { mode: 0o600, flag: 'w' });
  chmodSync(file, 0o600);
  return { token, source: 'file', created: true, file };
}

/** Constant-time comparison that doesn't leak length (both sides are hashed first). */
export function tokensEqual(provided: string | undefined | null, expected: string): boolean {
  if (typeof provided !== 'string' || provided.length === 0) return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export function setupInstructions(token: string, port: number): string {
  return [
    '',
    '┌─ Pinpoint channel token ─────────────────────────────────────────────',
    `│ ${token}`,
    '├──────────────────────────────────────────────────────────────────────',
    '│ 1. Open the Pinpoint extension options (right-click the toolbar icon → Options).',
    '│ 2. Under "Claude Code channels", add a row:',
    `│      origin pattern: *   port: ${port}   secret: <the token above>`,
    '│ 3. Click "Test connection".',
    '│ The token is stored in ~/.pinpoint/token; print it again with',
    '│   node <path>/pinpoint-channel.mjs token',
    '└──────────────────────────────────────────────────────────────────────',
    '',
  ].join('\n');
}
