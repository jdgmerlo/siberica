import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  avatarUrl: string;
}

export type GoogleIdTokenVerifier = (idToken: string) => Promise<VerifiedGoogleIdentity>;

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

export interface PublicFirebaseWebConfig {
  enabled: boolean;
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

function readFirebaseConfigFile(): Record<string, unknown> | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, unknown>;
      }
    }
  } catch {
    // Ignore missing/malformed config
  }
  return null;
}

function resolveFirebaseProjectId(): string {
  const fromEnv = String(process.env.FIREBASE_PROJECT_ID || '').trim();
  if (fromEnv) return fromEnv;
  const cfg = readFirebaseConfigFile();
  if (cfg && typeof cfg.projectId === 'string' && cfg.projectId.trim()) {
    return cfg.projectId.trim();
  }
  return '';
}

export function getPublicFirebaseWebConfig(): PublicFirebaseWebConfig {
  const cfg = readFirebaseConfigFile();
  const projectId =
    String(process.env.FIREBASE_PROJECT_ID || '').trim() ||
    (cfg && typeof cfg.projectId === 'string' ? cfg.projectId.trim() : '');
  const apiKey =
    String(process.env.FIREBASE_WEB_API_KEY || '').trim() ||
    (cfg && typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '');
  const authDomain =
    String(process.env.FIREBASE_AUTH_DOMAIN || '').trim() ||
    (cfg && typeof cfg.authDomain === 'string' ? cfg.authDomain.trim() : '') ||
    (projectId ? `${projectId}.firebaseapp.com` : '');
  const appId =
    String(process.env.FIREBASE_APP_ID || '').trim() ||
    (cfg && typeof cfg.appId === 'string' ? cfg.appId.trim() : '');

  const enabled = Boolean(projectId && apiKey && authDomain && appId);
  return {
    enabled,
    apiKey: enabled ? apiKey : '',
    authDomain: enabled ? authDomain : '',
    projectId: enabled ? projectId : '',
    appId: enabled ? appId : '',
  };
}

function parseCacheControlMaxAgeMs(headerValue: string | null): number {
  if (!headerValue) return 300_000;
  const match = /max-age=(\d+)/i.exec(headerValue);
  if (!match) return 300_000;
  const sec = Number(match[1]);
  if (!Number.isFinite(sec) || sec <= 0) return 300_000;
  return Math.min(Math.max(sec, 60), 86_400) * 1000;
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAtMs > now) {
    return cachedCerts.certs;
  }
  const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, { method: 'GET' });
  if (!res.ok) {
    throw new Error('No se pudieron obtener los certificados de verificación de Google.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const ttlMs = parseCacheControlMaxAgeMs(res.headers.get('cache-control'));
  cachedCerts = { certs, expiresAtMs: now + ttlMs };
  return certs;
}

export function resetGoogleCertsCacheForTest(): void {
  cachedCerts = null;
}

export async function verifyFirebaseGoogleIdToken(
  rawToken: string,
): Promise<VerifiedGoogleIdentity> {
  const token = String(rawToken || '').trim();
  const segments = token.split('.');
  if (segments.length !== 3 || !segments[0] || !segments[1] || !segments[2]) {
    throw new Error('Token de Google inválido.');
  }

  const projectId = resolveFirebaseProjectId();
  if (!projectId) {
    throw new Error('Autenticación con Google no configurada en este servidor.');
  }

  let header: { alg?: unknown; kid?: unknown };
  let payload: {
    aud?: unknown;
    iss?: unknown;
    sub?: unknown;
    email?: unknown;
    email_verified?: unknown;
    name?: unknown;
    picture?: unknown;
    exp?: unknown;
    iat?: unknown;
    auth_time?: unknown;
  };
  try {
    header = JSON.parse(Buffer.from(segments[0], 'base64url').toString('utf8')) as typeof header;
    payload = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8')) as typeof payload;
  } catch {
    throw new Error('Token de Google malformado.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    throw new Error('Algoritmo o clave de firma de Google inválidos.');
  }

  let certs = await fetchGooglePublicCerts(false);
  let pemCert = certs[header.kid];
  if (!pemCert) {
    certs = await fetchGooglePublicCerts(true);
    pemCert = certs[header.kid];
  }
  if (!pemCert) {
    throw new Error('No se encontró la clave pública de verificación para este token.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${segments[0]}.${segments[1]}`);
  verifier.end();
  const signatureOk = verifier.verify(pemCert, Buffer.from(segments[2], 'base64url'));
  if (!signatureOk) {
    throw new Error('Firma criptográfica de Google inválida.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (payload.aud !== projectId || payload.iss !== expectedIssuer) {
    throw new Error('El token de Google no pertenece a esta aplicación.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('La autorización de Google expiró. Volvé a iniciar sesión.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Marca de tiempo de token de Google inválida.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new Error('Identificador de usuario Google inválido.');
  }
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) {
    throw new Error('Tu cuenta de Google no devolvió un correo electrónico válido.');
  }
  if (payload.email_verified !== true) {
    throw new Error('Tu correo de Google debe estar verificado para ingresar.');
  }

  const displayName =
    typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim().slice(0, 80)
      : email.split('@')[0];
  const avatarUrl =
    typeof payload.picture === 'string' && /^https:\/\//i.test(payload.picture.trim())
      ? payload.picture.trim().slice(0, 500)
      : '';

  return {
    sub: payload.sub.trim(),
    email,
    emailVerified: true,
    displayName,
    avatarUrl,
  };
}
