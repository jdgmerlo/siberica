import crypto from 'node:crypto';

const ENCRYPTED_PREFIX = 'enc:v1:';
const AAD_CONTEXT = Buffer.from('siberica:secrets:v1', 'utf8');

let warnedFallback = false;

const MIN_ENCRYPTION_KEY_LENGTH = 16;

export function assertProductionEncryptionKeyConfigured(): void {
  if (process.env.NODE_ENV !== 'production') return;
  const key = (process.env.ENCRYPTION_KEY ?? '').trim();
  if (key.length < MIN_ENCRYPTION_KEY_LENGTH) {
    throw new Error(
      `[SIBERICA Secrets] Configuración inválida en producción: ENCRYPTION_KEY debe estar definida con al menos ${MIN_ENCRYPTION_KEY_LENGTH} caracteres.`,
    );
  }
}

function resolveEncryptionKey(customKeyOverride?: string): Buffer {
  const isProd = process.env.NODE_ENV === 'production';

  if (customKeyOverride !== undefined) {
    const cleanOverride = customKeyOverride.trim();
    if (cleanOverride.length < MIN_ENCRYPTION_KEY_LENGTH) {
      throw new Error(
        `ENCRYPTION_KEY inválida: se requieren al menos ${MIN_ENCRYPTION_KEY_LENGTH} caracteres.`,
      );
    }
    return crypto
      .createHmac('sha256', 'siberica:secrets-at-rest:primary:v1')
      .update(cleanOverride, 'utf8')
      .digest();
  }

  const explicitKey = (process.env.ENCRYPTION_KEY ?? '').trim();
  if (explicitKey.length > 0) {
    if (explicitKey.length < MIN_ENCRYPTION_KEY_LENGTH) {
      throw new Error(
        `ENCRYPTION_KEY configurada es demasiado corta (mínimo ${MIN_ENCRYPTION_KEY_LENGTH} caracteres).`,
      );
    }
    return crypto
      .createHmac('sha256', 'siberica:secrets-at-rest:primary:v1')
      .update(explicitKey, 'utf8')
      .digest();
  }

  if (isProd) {
    throw new Error(
      `ENCRYPTION_KEY no está definida en producción (mínimo ${MIN_ENCRYPTION_KEY_LENGTH} caracteres).`,
    );
  }

  if (!warnedFallback) {
    warnedFallback = true;
    console.warn(
      '[SIBERICA Secrets] ENCRYPTION_KEY no definida en desarrollo/test; usando clave efímera local de desarrollo.',
    );
  }

  const localSeed = `${process.env.DATABASE_URL_APP || ''}|${process.cwd()}|siberica-dev-secrets`;
  return crypto
    .createHmac('sha256', 'siberica:secrets-at-rest:dev-fallback:v1')
    .update(localSeed, 'utf8')
    .digest();
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_PREFIX);
}

export function hasDedicatedEncryptionKey(): boolean {
  return Boolean(
    process.env.ENCRYPTION_KEY && process.env.ENCRYPTION_KEY.trim().length >= MIN_ENCRYPTION_KEY_LENGTH,
  );
}

export function encryptSecret(
  plaintext: string | null | undefined,
  customKeyOverride?: string,
): string {
  const raw = String(plaintext ?? '');
  if (!raw.trim()) return '';
  if (isEncryptedSecret(raw)) return raw;

  const key = resolveEncryptionKey(customKeyOverride);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(AAD_CONTEXT);
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(
  stored: string | null | undefined,
  customKeyOverride?: string,
): string {
  const raw = String(stored ?? '');
  if (!raw) return '';
  if (!isEncryptedSecret(raw)) return raw;

  const payload = raw.slice(ENCRYPTED_PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Formato de credencial cifrada inválido.');
  }

  const [ivB64, tagB64, cipherB64] = parts;
  if (!ivB64 || !tagB64 || !cipherB64) {
    throw new Error('Credencial cifrada incompleta o corrupta.');
  }

  try {
    const key = resolveEncryptionKey(customKeyOverride);
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(cipherB64, 'base64url');

    if (iv.length !== 12 || tag.length !== 16) {
      throw new Error('Metadatos de cifrado inválidos.');
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(AAD_CONTEXT);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new Error(
      'No se pudo descifrar una credencial protegida (verificá ENCRYPTION_KEY o integridad del registro).',
    );
  }
}
