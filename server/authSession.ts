import crypto from 'node:crypto';

const MIN_SESSION_SECRET_LENGTH = 16;
let devEphemeralSigningSecret: string | null = null;
const lastRevokedAtByAccount = new Map<string, number>();

export function assertProductionAuthSecretsConfigured(): void {
  if (process.env.NODE_ENV !== 'production') return;
  const configured = String(process.env.SESSION_SECRET ?? '').trim();
  if (configured.length < MIN_SESSION_SECRET_LENGTH) {
    throw new Error(
      `[SIBERICA Auth] Configuración inválida en producción: SESSION_SECRET debe estar definida con al menos ${MIN_SESSION_SECRET_LENGTH} caracteres.`,
    );
  }
}

function resolveSigningSecret(): string {
  const configured = String(process.env.SESSION_SECRET ?? '').trim();
  if (configured.length > 0) {
    if (configured.length < MIN_SESSION_SECRET_LENGTH) {
      throw new Error(
        `SESSION_SECRET inválida: debe tener al menos ${MIN_SESSION_SECRET_LENGTH} caracteres.`,
      );
    }
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      `SESSION_SECRET no está definida en producción (mínimo ${MIN_SESSION_SECRET_LENGTH} caracteres).`,
    );
  }

  if (!devEphemeralSigningSecret) {
    devEphemeralSigningSecret = crypto.randomBytes(32).toString('hex');
  }
  return devEphemeralSigningSecret;
}

export type SessionScope = 'staff' | 'owner' | 'diner';

export const STAFF_SESSION_COOKIE = 'restia_staff_session';
export const OWNER_SESSION_COOKIE = 'restia_owner_session';
export const DINER_SESSION_COOKIE = 'siberica_diner_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12h
export const DINER_SESSION_TTL_SECONDS = 60 * 60 * 24 * 180; // 180 días (sesión persistente hasta cerrar sesión)

export interface SessionTokenPayload {
  uid: string;
  email: string;
  displayName: string;
  scope: SessionScope;
  jti: string;
  iat: number;
  exp: number;
}

export function markUserSessionRevocationEpoch(
  email: string,
  scope: SessionScope,
  revokedAtMs: number,
): void {
  const key = `${scope}:${email.trim().toLowerCase()}`;
  const prev = lastRevokedAtByAccount.get(key) ?? 0;
  if (revokedAtMs > prev) {
    lastRevokedAtByAccount.set(key, revokedAtMs);
  }
}

export function getUserSessionRevocationEpoch(email: string, scope: SessionScope): number {
  return lastRevokedAtByAccount.get(`${scope}:${email.trim().toLowerCase()}`) ?? 0;
}

export function isHttpsRequest(req: {
  secure?: boolean;
  headers?: Record<string, string | string[] | undefined>;
}): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers?.['x-forwarded-proto'];
  const protoValue = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  if (typeof protoValue === 'string' && protoValue.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  const originHeader = req.headers?.origin;
  const originValue = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  if (typeof originValue === 'string' && originValue.toLowerCase().startsWith('https://')) {
    return true;
  }
  return false;
}

export function readCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader || !name) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key !== name) continue;
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

function formatSessionCookieDirective(
  name: string,
  value: string,
  maxAgeSeconds: number,
  https: boolean,
  expiresEpoch?: string,
): string {
  const segments = [
    `${name}=${value ? encodeURIComponent(value) : ''}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    ...(expiresEpoch ? [`Expires=${expiresEpoch}`] : []),
    'HttpOnly',
    ...(https ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
  ];
  return segments.join('; ');
}

export function setSessionCookie(
  req: { secure?: boolean; headers?: Record<string, string | string[] | undefined> },
  res: { append: (field: string, value: string | string[]) => unknown },
  name: string,
  token: string,
  maxAgeSeconds: number = SESSION_TTL_SECONDS,
): void {
  const https = isHttpsRequest(req);
  const expiresEpoch = new Date(Date.now() + maxAgeSeconds * 1000).toUTCString();
  res.append(
    'Set-Cookie',
    formatSessionCookieDirective(name, token, maxAgeSeconds, https, expiresEpoch),
  );
}

export function clearSessionCookie(
  req: { secure?: boolean; headers?: Record<string, string | string[] | undefined> },
  res: { append: (field: string, value: string | string[]) => unknown },
  name: string,
): void {
  const https = isHttpsRequest(req);
  res.append(
    'Set-Cookie',
    formatSessionCookieDirective(name, '', 0, https, 'Thu, 01 Jan 1970 00:00:00 GMT'),
  );
}

export function hashPassword(password: string): { salt: string; hash: string } {
  if (password.length < 6) {
    throw new Error('La contraseña debe tener al menos 6 caracteres.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function hashPin(rawPin: string): { salt: string; hash: string } {
  const pin = String(rawPin || '').trim();
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error('El PIN rápido debe tener entre 4 y 6 dígitos numéricos.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPin(rawPin: string, salt: string, expectedHash: string): boolean {
  const pin = String(rawPin || '').trim();
  if (!/^\d{4,6}$/.test(pin) || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(pin, salt, 64);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function signRestaurantSessionToken(
  user: {
    uid: string;
    email: string;
    displayName: string;
  },
  scope: SessionScope = 'staff',
): string {
  const signingSecret = resolveSigningSecret();
  const minEpoch = getUserSessionRevocationEpoch(user.email, scope);
  const issuedAt = Math.max(Date.now(), minEpoch + 1);
  const ttlSeconds = scope === 'diner' ? DINER_SESSION_TTL_SECONDS : SESSION_TTL_SECONDS;
  const payload: SessionTokenPayload = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    scope,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: issuedAt,
    exp: issuedAt + 1000 * ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', signingSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyRestaurantSessionToken(
  token: string,
  expectedScope?: SessionScope,
): SessionTokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;

  let signingSecret: string;
  try {
    signingSecret = resolveSigningSecret();
  } catch {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', signingSecret)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SessionTokenPayload;
    if (
      !decoded?.uid ||
      !decoded?.email ||
      typeof decoded.jti !== 'string' ||
      decoded.jti.length < 16 ||
      typeof decoded.iat !== 'number' ||
      !Number.isFinite(decoded.iat) ||
      typeof decoded.exp !== 'number' ||
      !Number.isFinite(decoded.exp)
    ) {
      return null;
    }
    if (decoded.exp < Date.now()) return null;
    const tokenScope: SessionScope =
      decoded.scope === 'owner' ? 'owner' : decoded.scope === 'diner' ? 'diner' : 'staff';
    if (expectedScope && tokenScope !== expectedScope) return null;
    return { ...decoded, scope: tokenScope };
  } catch {
    return null;
  }
}
