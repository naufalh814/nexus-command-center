import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { auditLog, getSetting, setSetting } from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_HASH_KEY = 'admin_passcode_hash';

interface PairCodeEntry {
  expiresAt: number;
}

const pairCodes = new Map<string, PairCodeEntry>();

function hashPasscode(passcode: string, saltHex?: string): string {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscode(passcode: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(passcode, salt, 64);
  const target = Buffer.from(hashHex, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

export function hasConfiguredPasscode(): boolean {
  const envPass = (process.env.NEXUS_ACCESS_TOKEN || '').trim();
  if (envPass.length > 0) return true;
  const dbHash = getSetting(ADMIN_HASH_KEY, '').trim();
  return dbHash.length > 0;
}

export function issueBearerToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: 'workstation-admin',
      iat: Date.now(),
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
      jti: crypto.randomBytes(8).toString('hex'),
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyBearerToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { exp?: number };
    return typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export function verifyAdminCredential(passcode: string): boolean {
  const trimmed = passcode.trim();
  if (!trimmed) return false;
  const envPass = (process.env.NEXUS_ACCESS_TOKEN || '').trim();
  if (envPass.length > 0) {
    const a = Buffer.from(trimmed);
    const b = Buffer.from(envPass);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const dbHash = getSetting(ADMIN_HASH_KEY, '').trim();
  if (!dbHash) return false;
  return verifyPasscode(trimmed, dbHash);
}

export function claimInitialPasscode(passcode: string): string {
  if (hasConfiguredPasscode()) {
    throw new Error('Passcode has already been claimed');
  }
  const trimmed = passcode.trim();
  if (trimmed.length < 4) {
    throw new Error('Passcode must be at least 4 characters');
  }
  const hashed = hashPasscode(trimmed);
  setSetting(ADMIN_HASH_KEY, hashed);
  auditLog('security', 'claim_passcode', 'Initial workstation passcode claimed');
  return issueBearerToken();
}

export function createPairingCode(): { code: string; expiresInSec: number } {
  const now = Date.now();
  for (const [k, v] of pairCodes.entries()) {
    if (v.expiresAt <= now) pairCodes.delete(k);
  }
  const code = crypto.randomBytes(12).toString('base64url');
  pairCodes.set(code, { expiresAt: now + 5 * 60 * 1000 });
  auditLog('security', 'pair_code_created', 'Issued 5-minute single-use QR pairing code');
  return { code, expiresInSec: 300 };
}

export function exchangePairingCode(code: string): string | null {
  const entry = pairCodes.get(code);
  if (!entry) return null;
  pairCodes.delete(code);
  if (entry.expiresAt <= Date.now()) return null;
  auditLog('security', 'pair_code_redeemed', 'Paired device session granted');
  return issueBearerToken();
}

export function extractTokenFromRequest(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return undefined;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractTokenFromRequest(req);
  if (!verifyBearerToken(token)) {
    res.status(401).json({ error: 'Unauthorized: valid session token required' });
    return;
  }
  next();
}

export function isTrustedClientOrigin(origin: string): boolean {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    // Capacitor Android/iOS WebView and Ionic schemes
    if (u.protocol === 'capacitor:' || u.protocol === 'ionic:') return true;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
    const appUrl = (process.env.APP_URL || '').trim();
    if (appUrl && /^https?:\/\//i.test(appUrl)) {
      if (u.origin === new URL(appUrl).origin) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function deriveNodeCryptoKey(): Buffer {
  return crypto.createHash('sha256').update(SESSION_SECRET).digest();
}

export function encryptNodeSecret(plain: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveNodeCryptoKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decryptNodeSecret(packedB64: string): string {
  if (!packedB64) return '';
  try {
    const packed = Buffer.from(packedB64, 'base64');
    const iv = packed.subarray(0, 12);
    const tag = packed.subarray(12, 28);
    const enc = packed.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveNodeCryptoKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

