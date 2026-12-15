import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../index.ts';
import {
  auditLogs,
  fiscalConfigs,
  guestFeedbacks,
  ingredients,
  memberships,
  planChangeRequests,
  productRecipes,
  products,
  saasSettings,
  stockMovements,
  tenants,
  type OrderItemJson,
  type TenantAiOverrideJson,
} from '../schema.ts';
import {
  resolveStaffPermissions,
  type BillingCycle,
  type ErrorReportSeverity,
  type ErrorReportSourceApp,
  type ErrorReportStatus,
  type GuestFeedbackRecord,
  type IngredientRecord,
  type IngredientUnit,
  type PlanChangeRequestRecord,
  type PlanChangeRequestStatus,
  type SaasSettingsRecord,
  type SubscriptionStatus,
} from '../../types.ts';

export type OrderStatus =
  | 'Received'
  | 'Accepted'
  | 'InPreparation'
  | 'Ready'
  | 'Delivered'
  | 'Rejected'
  | 'Cancelled';

export type StaffRole = 'restaurant_admin' | 'waiter' | 'kitchen';
export type TableStatus = 'available' | 'browsing' | 'occupied' | 'attention_needed' | 'reserved';
export type ReservationStatus = 'confirmed' | 'seated' | 'cancelled' | 'completed';
export type TableRequestType = 'call_waiter' | 'request_bill';
export type TenantPlan = 'Starter' | 'Pro' | 'Enterprise' | string;
export type TenantStatus = 'active' | 'suspended';
export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'mercadopago' | 'other';
export type InvoiceType =
  | 'Factura A'
  | 'Factura B'
  | 'Factura C'
  | 'Ticket X'
  | 'Nota de Crédito A'
  | 'Nota de Crédito B'
  | 'Nota de Crédito C';
export type TaxCondition = 'Responsable Inscripto' | 'Monotributista' | 'Exento' | 'Consumidor Final';
export type FiscalEmissionMode = 'electronic_wsfe' | 'internal';
export type {
  BillingCycle,
  ErrorReportSeverity,
  ErrorReportSourceApp,
  ErrorReportStatus,
  SubscriptionStatus,
};

export class TableReservedError extends Error {
  constructor(message = 'Mesa reservada, disculpe las molestias') {
    super(message);
    this.name = 'TableReservedError';
  }
}

export class PlanRestrictionError extends Error {
  code: 'PLAN_UPGRADE_REQUIRED' | 'PLAN_LIMIT_REACHED' | 'SUBSCRIPTION_EXPIRED';
  httpStatus: number;
  constructor(
    message: string,
    code:
      | 'PLAN_UPGRADE_REQUIRED'
      | 'PLAN_LIMIT_REACHED'
      | 'SUBSCRIPTION_EXPIRED' = 'PLAN_UPGRADE_REQUIRED',
    httpStatus = 403,
  ) {
    super(message);
    this.name = 'PlanRestrictionError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export class SupervisorPinRequiredError extends Error {
  code: 'SUPERVISOR_PIN_REQUIRED' | 'INVALID_SUPERVISOR_PIN';
  requiredPermission: string;
  httpStatus: number;
  constructor(
    message: string,
    requiredPermission: string,
    code: 'SUPERVISOR_PIN_REQUIRED' | 'INVALID_SUPERVISOR_PIN' = 'SUPERVISOR_PIN_REQUIRED',
  ) {
    super(message);
    this.name = 'SupervisorPinRequiredError';
    this.code = code;
    this.requiredPermission = requiredPermission;
    this.httpStatus = 403;
  }
}

export class AccountSecurityError extends Error {
  httpStatus: number;
  constructor(message: string, httpStatus = 403) {
    super(message);
    this.name = 'AccountSecurityError';
    this.httpStatus = httpStatus;
  }
}

export function isConfiguredOwnerEmail(email: string): boolean {
  const envEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!envEmail || !envEmail.includes('@')) return false;
  return envEmail === String(email || '').trim().toLowerCase();
}

export function timingSafeStringsEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export type SensitiveOperationKind =
  | 'cancel_order'
  | 'edit_accepted_order'
  | 'apply_discount'
  | 'issue_credit_note';

export interface OrderItemInput {
  productId: number;
  quantity: number;
  variantId?: string;
  modifierOptionIds?: string[];
  comboOptionIds?: string[];
  notes?: string;
}

export type DbTxLike = Pick<typeof db, 'select' | 'insert' | 'update'>;

export const DEFAULT_TENANT_THEME_PALETTE_JSON_FALLBACK = {
  presetId: 'siberica_cobalt',
  accentHex: '#0066E6',
  accentHoverHex: '#0052B8',
  sidebarHex: '#081226',
  canvasHex: '#F3F7FC',
  surfaceHex: '#FFFFFF',
};

export function serializeSafeMembership(
  row: typeof memberships.$inferSelect,
  displayName?: string,
) {
  const { pinSalt, pinHash, ...safe } = row;
  return {
    ...safe,
    displayName: displayName || safe.email.split('@')[0],
    hasPin: Boolean(pinSalt && pinHash),
    permissionsJson: resolveStaffPermissions(safe.role as StaffRole, safe.permissionsJson),
  };
}

export function normalizeTenantAiOverride(
  raw: TenantAiOverrideJson | null | undefined,
): TenantAiOverrideJson | null {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.mode !== 'online' && raw.mode !== 'local') return null;
  const clampTimeout = (v: unknown) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return undefined;
    return Math.max(5000, Math.min(600000, n));
  };
  return {
    mode: raw.mode,
    ...(typeof raw.aiEnabled === 'boolean' ? { aiEnabled: raw.aiEnabled } : {}),
    ...(typeof raw.onlineChatModel === 'string' && raw.onlineChatModel.trim()
      ? { onlineChatModel: raw.onlineChatModel.trim().slice(0, 100) }
      : {}),
    ...(typeof raw.onlineFallbackModel === 'string' && raw.onlineFallbackModel.trim()
      ? { onlineFallbackModel: raw.onlineFallbackModel.trim().slice(0, 100) }
      : {}),
    ...(typeof raw.onlineEmbeddingModel === 'string' && raw.onlineEmbeddingModel.trim()
      ? { onlineEmbeddingModel: raw.onlineEmbeddingModel.trim().slice(0, 100) }
      : {}),
    ...(raw.localProvider === 'ollama' || raw.localProvider === 'openai_compatible'
      ? { localProvider: raw.localProvider }
      : {}),
    ...(typeof raw.localBaseUrl === 'string' && raw.localBaseUrl.trim()
      ? { localBaseUrl: raw.localBaseUrl.trim().slice(0, 300) }
      : {}),
    ...(typeof raw.localChatModel === 'string' && raw.localChatModel.trim()
      ? { localChatModel: raw.localChatModel.trim().slice(0, 120) }
      : {}),
    ...(typeof raw.localEmbeddingModel === 'string' && raw.localEmbeddingModel.trim()
      ? { localEmbeddingModel: raw.localEmbeddingModel.trim().slice(0, 120) }
      : {}),
    ...(raw.localRequestTimeoutMs !== undefined
      ? { localRequestTimeoutMs: clampTimeout(raw.localRequestTimeoutMs) }
      : {}),
    ...(typeof raw.updatedByEmail === 'string' && raw.updatedByEmail.trim()
      ? { updatedByEmail: raw.updatedByEmail.trim().slice(0, 160) }
      : {}),
    ...(typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
      ? { updatedAt: raw.updatedAt.trim() }
      : {}),
  };
}

export function serializeSafeTenant(row: typeof tenants.$inferSelect) {
  const {
    mercadoPagoAccessToken,
    mercadoPagoWebhookSecret,
    aggregatorWebhookSecret,
    whatsappAccessToken,
    ...safe
  } = row;
  const rawPalette = safe.themePaletteJson;
  const isLegacyTealPalette =
    rawPalette?.presetId === 'restia_teal' ||
    (String(rawPalette?.accentHex || '').toUpperCase() === '#0F766E' &&
      String(rawPalette?.sidebarHex || '').toUpperCase() === '#0B111B');
  return {
    ...safe,
    aiOverrideJson: normalizeTenantAiOverride(safe.aiOverrideJson),
    themePaletteJson: isLegacyTealPalette
      ? { ...DEFAULT_TENANT_THEME_PALETTE_JSON_FALLBACK }
      : {
          ...DEFAULT_TENANT_THEME_PALETTE_JSON_FALLBACK,
          ...(rawPalette || {}),
        },
    hasMercadoPagoApiToken: Boolean(mercadoPagoAccessToken),
    hasMercadoPagoWebhookSecret: Boolean(mercadoPagoWebhookSecret),
    hasAggregatorWebhookSecret: Boolean(aggregatorWebhookSecret),
    hasWhatsappAccessToken: Boolean(whatsappAccessToken),
  };
}

export function serializeSafeFiscalConfig(row: typeof fiscalConfigs.$inferSelect) {
  const {
    afipCertificatePem,
    afipPrivateKeyPem,
    afipWsaaToken,
    afipWsaaSign,
    ...safe
  } = row;
  return {
    ...safe,
    emissionMode: (row.emissionMode === 'internal' ? 'internal' : 'electronic_wsfe') as FiscalEmissionMode,
    afipEnvironment: (row.afipEnvironment === 'produccion' ? 'produccion' : 'homologacion') as
      | 'homologacion'
      | 'produccion',
    hasAfipCertificate: Boolean(afipCertificatePem && afipCertificatePem.trim().length > 0),
    hasAfipPrivateKey: Boolean(afipPrivateKeyPem && afipPrivateKeyPem.trim().length > 0),
    afipWsaaExpiresAt: row.afipWsaaExpiresAt ? row.afipWsaaExpiresAt.toISOString() : null,
  };
}

export function serializeIngredient(row: typeof ingredients.$inferSelect): IngredientRecord {
  const prev = row.previousCostPerUnitCents;
  const curr = row.costPerUnitCents;
  const costChangePct =
    prev > 0 && curr > 0 ? Math.round(((curr - prev) / prev) * 1000) / 10 : 0;
  return {
    ...row,
    unit: (['kg', 'g', 'l', 'ml', 'un'].includes(row.unit) ? row.unit : 'kg') as IngredientUnit,
    costChangePct,
    isLowStock: row.minStockMilli > 0 && row.currentStockMilli <= row.minStockMilli,
    lastPurchaseAt: row.lastPurchaseAt ? row.lastPurchaseAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeGuestFeedback(row: typeof guestFeedbacks.$inferSelect): GuestFeedbackRecord {
  return {
    ...row,
    routedTo: row.routedTo === 'private_alert' ? 'private_alert' : 'google_maps',
    status: (row.status as GuestFeedbackRecord['status']) || 'new',
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializePlanChangeRequest(
  row: typeof planChangeRequests.$inferSelect,
): PlanChangeRequestRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    tenantName: row.tenantName,
    currentPlanCode: row.currentPlanCode,
    requestedPlanCode: row.requestedPlanCode,
    billingCycle: row.billingCycle === 'annual' ? 'annual' : 'monthly',
    paymentGateway:
      row.paymentGateway === 'mercadopago_saas'
        ? 'mercadopago_saas'
        : row.paymentGateway === 'transfer'
          ? 'transfer'
          : 'card_recurring',
    cardLast4: row.cardLast4,
    billingEmail: row.billingEmail,
    autoRenew: row.autoRenew,
    requestedByEmail: row.requestedByEmail,
    notes: row.notes,
    status: (row.status as PlanChangeRequestStatus) || 'pending',
    reviewedByEmail: row.reviewedByEmail,
    reviewNotes: row.reviewNotes,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeSaasSettings(row: typeof saasSettings.$inferSelect): SaasSettingsRecord {
  return {
    id: row.id,
    brandName: row.brandName,
    supportEmail: row.supportEmail,
    defaultCurrency: row.defaultCurrency,
    defaultVatRate: row.defaultVatRate,
    defaultPrepMinutes: row.defaultPrepMinutes,
    qrSessionTtlHours: row.qrSessionTtlHours,
    reservationBlockMinutes: row.reservationBlockMinutes,
    maxOrderItemsPerSubmit: row.maxOrderItemsPerSubmit,
    maintenanceMode: row.maintenanceMode,
    maintenanceMessage: row.maintenanceMessage,
    errorCaptureConsoleEnabled: row.errorCaptureConsoleEnabled,
    auditRetentionDays: row.auditRetentionDays,
    aiEnabled: row.aiEnabled,
    aiMode: row.aiMode === 'local' ? 'local' : 'online',
    onlineChatModel: row.onlineChatModel,
    onlineFallbackModel: row.onlineFallbackModel,
    onlineEmbeddingModel: row.onlineEmbeddingModel,
    localProvider: row.localProvider === 'openai_compatible' ? 'openai_compatible' : 'ollama',
    localBaseUrl: row.localBaseUrl,
    localChatModel: row.localChatModel,
    localEmbeddingModel: row.localEmbeddingModel,
    localRequestTimeoutMs: row.localRequestTimeoutMs,
    ragTopKQr: row.ragTopKQr,
    ragTopKAdmin: row.ragTopKAdmin,
    smtpHost: row.smtpHost,
    smtpPort: row.smtpPort,
    smtpSecure: row.smtpSecure,
    smtpUser: row.smtpUser,
    smtpFromEmail: row.smtpFromEmail,
    smtpReplyTo: row.smtpReplyTo,
    hasSmtpPassword: Boolean(row.smtpPass && row.smtpPass.trim().length > 0),
    whatsappPhoneNumberId: row.whatsappPhoneNumberId,
    hasWhatsappAccessToken: Boolean(row.whatsappAccessToken && row.whatsappAccessToken.trim().length > 0),
    saasMpPublicKey: row.saasMpPublicKey,
    hasSaasMpAccessToken: Boolean(row.saasMpAccessToken && row.saasMpAccessToken.trim().length > 0),
    hasSaasMpWebhookSecret: Boolean(row.saasMpWebhookSecret && row.saasMpWebhookSecret.trim().length > 0),
    autoBillingEnabled: row.autoBillingEnabled,
    lastBillingRunAt: row.lastBillingRunAt ? row.lastBillingRunAt.toISOString() : null,
    lastPurgeRunAt: row.lastPurgeRunAt ? row.lastPurgeRunAt.toISOString() : null,
    systemVersion: row.systemVersion || '1.0.0',
    systemVersionNotes: row.systemVersionNotes || '',
    systemVersionUpdatedAt: row.systemVersionUpdatedAt
      ? row.systemVersionUpdatedAt.toISOString()
      : row.updatedAt.toISOString(),
    updatedByEmail: row.updatedByEmail,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function validateSafeHttpsUrl(raw: string | undefined, fieldLabel: string): string {
  const clean = String(raw || '').trim().slice(0, 400);
  if (!clean) return '';
  if (/[\u0000-\u001f\u007f\s]/.test(clean)) {
    throw new Error(`${fieldLabel} contiene espacios o caracteres inválidos.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error(`${fieldLabel} debe ser una URL válida comenzando con https://.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`Por seguridad, ${fieldLabel} no debe incluir credenciales embebidas.`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Por seguridad, ${fieldLabel} debe usar protocolo https://.`);
  }
  return parsed.toString();
}

export function validateSafeAppOriginUrl(rawOrigin: string | undefined, fallback?: string): string {
  const candidate = String(rawOrigin || '').trim();
  const baseToValidate = candidate || fallback || '';
  if (!baseToValidate) {
    throw new Error('Origen de redirección inválido o vacío.');
  }
  if (/[\u0000-\u001f\u007f\s]/.test(baseToValidate)) {
    throw new Error('Origen de redirección inválido por seguridad.');
  }
  let parsed: URL;
  try {
    parsed = new URL(baseToValidate);
  } catch {
    throw new Error('Origen de redirección inválido.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Protocolo de redirección inválido por seguridad.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('El origen de redirección no puede incluir credenciales.');
  }

  const hostOnly = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const originLower = parsed.origin.toLowerCase();
  const isProd = process.env.NODE_ENV === 'production';

  const envAppUrl = String(process.env.APP_URL || '').trim();
  if (envAppUrl && envAppUrl !== 'MY_APP_URL') {
    try {
      if (new URL(envAppUrl).origin.toLowerCase() === originLower) {
        return parsed.origin;
      }
    } catch {
      // ignore malformed APP_URL
    }
  }

  const allowedExtras = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);
  if (allowedExtras.includes(originLower)) {
    return parsed.origin;
  }

  if (hostOnly === 'localhost' || hostOnly === '127.0.0.1' || hostOnly === '::1') {
    if (!isProd || !envAppUrl || envAppUrl === 'MY_APP_URL') {
      return parsed.origin;
    }
  }

  if (!isProd && /^ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(hostOnly)) {
    return parsed.origin;
  }

  throw new Error('Origen de redirección no autorizado por la política de seguridad.');
}

const INTERNAL_INFRA_HOSTNAMES = new Set([
  'postgres',
  'redis',
  'siberica-postgres',
  'siberica-redis',
  'db',
  'database',
  'mysql',
  'mariadb',
  'mongo',
  'mongodb',
  'rabbitmq',
  'kafka',
  'elasticsearch',
  'memcached',
  'host.docker.internal',
  'gateway.docker.internal',
  'docker.for.mac.localhost',
  'docker.for.win.localhost',
  'kubernetes',
  'kubernetes.default',
  'metadata',
  'metadata.google.internal',
  'metadata.aws.internal',
  'instance-data',
]);

function isBlockedInternalHostname(rawHost: string, opts: { allowLocalhost: boolean }): boolean {
  const clean = String(rawHost || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');
  if (!clean) return true;
  if (!opts.allowLocalhost && (clean === 'localhost' || clean.endsWith('.localhost'))) {
    return true;
  }
  if (INTERNAL_INFRA_HOSTNAMES.has(clean)) {
    return true;
  }
  if (
    clean.endsWith('.internal') ||
    clean.endsWith('.svc') ||
    clean.endsWith('.cluster.local') ||
    clean.endsWith('.localdomain')
  ) {
    return true;
  }
  return false;
}

const BLOCKED_LOCAL_AI_INFRA_PORTS = new Set([
  22, 23, 25, 111, 135, 137, 138, 139, 445, 465, 587, 2375, 2376, 3306, 5432, 6379, 9200, 11211,
  27017,
]);

export function extractEmbeddedIpv4FromIpv6(ip: string): string | null {
  const clean = ip.toLowerCase().split('%')[0].replace(/\.+$/, '');
  const dottedMatch = clean.match(/^(?:0{0,4}:){0,5}(?:::ffff|::|0{1,4}:ffff):(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (dottedMatch && net.isIPv4(dottedMatch[1])) return dottedMatch[1];

  const hexPairMatch = clean.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hexPairMatch) {
    const hi = Number.parseInt(hexPairMatch[1], 16);
    const lo = Number.parseInt(hexPairMatch[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

export function hasNonCanonicalNumericIpv4Labels(host: string): boolean {
  const clean = String(host || '').trim().replace(/\.+$/, '');
  const labels = clean.split('.');
  if (labels.length === 0 || labels.length > 4) return false;
  const allNumeric = labels.every(
    (part) => /^\d+$/.test(part) || /^0x[0-9a-f]+$/i.test(part),
  );
  if (!allNumeric) return false;
  if (!net.isIPv4(clean)) return true;
  return labels.some((part) => (part.length > 1 && part.startsWith('0')) || /^0x/i.test(part));
}

export function isBlockedNetworkIp(
  rawIp: string,
  opts: { allowLoopback: boolean; allowUla: boolean },
): boolean {
  const clean = String(rawIp || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .split('%')[0]
    .replace(/\.+$/, '')
    .toLowerCase();
  if (!clean) return true;

  const embeddedV4 = extractEmbeddedIpv4FromIpv6(clean);
  if (embeddedV4) {
    return isBlockedNetworkIp(embeddedV4, opts);
  }

  if (net.isIPv4(clean)) {
    const octets = clean.split('.').map(Number);
    const [a, b] = octets;
    if (a === 0) return true;
    if (a === 127 && !opts.allowLoopback) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT RFC 6598
    if (a === 169 && b === 254) return true; // Link-local / Cloud metadata
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '0:0:0:0:0:0:0:0') return true;
    if ((clean === '::1' || clean === '0:0:0:0:0:0:0:1') && !opts.allowLoopback) return true;
    if (/^fe[89ab][0-9a-f]:/i.test(clean)) return true; // Link-local fe80::/10
    if (clean.startsWith('fd00:ec2:')) return true; // AWS IPv6 metadata
    if (!opts.allowUla && /^f[cd][0-9a-f]{0,2}:/i.test(clean)) return true; // ULA fc00::/7
    if (clean.startsWith('ff')) return true; // Multicast ff00::/8
    return false;
  }

  return false;
}

export function validatePrinterTcpHost(rawHost: string): string {
  const host = String(rawHost || '').trim().slice(0, 120);
  if (!host) return '';
  const unwrapped = host.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const lower = unwrapped.toLowerCase();
  if (
    !unwrapped ||
    lower.includes('://') ||
    /\s/.test(host) ||
    isBlockedInternalHostname(lower, { allowLocalhost: false }) ||
    hasNonCanonicalNumericIpv4Labels(lower) ||
    isBlockedNetworkIp(lower, { allowLoopback: false, allowUla: false })
  ) {
    throw new Error('Dirección de impresora inválida o bloqueada por seguridad.');
  }
  if (!/^[a-zA-Z0-9.:_-]+$/.test(unwrapped)) {
    throw new Error('La dirección de impresora contiene caracteres inválidos.');
  }
  if (!net.isIP(unwrapped) && unwrapped.includes(':')) {
    throw new Error('La dirección de impresora contiene caracteres inválidos.');
  }
  return unwrapped;
}

export async function assertSafePrinterTcpTarget(rawHost: string): Promise<string> {
  const host = validatePrinterTcpHost(rawHost);
  if (!host) {
    throw new Error('Falta configurar la dirección IP de la impresora.');
  }
  if (net.isIP(host)) {
    if (isBlockedNetworkIp(host, { allowLoopback: false, allowUla: false })) {
      throw new Error('Dirección de impresora inválida o bloqueada por seguridad.');
    }
    return host;
  }
  const resolved = await dns.lookup(host, { all: true }).catch(() => {
    throw new Error(`No se pudo resolver la dirección de la impresora (${host}).`);
  });
  if (!resolved.length) {
    throw new Error(`No se pudo resolver la dirección de la impresora (${host}).`);
  }
  for (const record of resolved) {
    if (isBlockedNetworkIp(record.address, { allowLoopback: false, allowUla: false })) {
      throw new Error('La dirección de impresora resuelve a una red interna bloqueada.');
    }
  }
  // Pin the validated resolved IP address to eliminate TOCTOU DNS rebinding before TCP connect
  return resolved[0].address;
}

export function validateLocalAiBaseUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('La URL del servidor de IA local es obligatoria.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('URL de IA local inválida. Ejemplo válido: http://127.0.0.1:11434');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('La URL de IA local debe usar protocolo http:// o https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('La URL de IA local no debe incluir credenciales embebidas.');
  }
  const portNum = parsed.port
    ? Number(parsed.port)
    : parsed.protocol === 'https:'
      ? 443
      : 80;
  if (BLOCKED_LOCAL_AI_INFRA_PORTS.has(portNum)) {
    throw new Error(`El puerto ${portNum} está bloqueado por seguridad para servidores de IA.`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (
    isBlockedInternalHostname(host, { allowLocalhost: true }) ||
    host.includes('169.254.169.254') ||
    hasNonCanonicalNumericIpv4Labels(host) ||
    isBlockedNetworkIp(host, { allowLoopback: true, allowUla: true })
  ) {
    throw new Error('Dirección bloqueada por seguridad.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const canonicalPort = parsed.port ? `:${parsed.port}` : '';
  const canonicalHost = net.isIPv6(host) ? `[${host}]` : host;
  return `${parsed.protocol}//${canonicalHost}${canonicalPort}${cleanPath}`;
}

export async function assertSafeLocalAiBaseUrl(rawUrl: string): Promise<string> {
  const target = await resolveSafeLocalAiRequestTarget(rawUrl);
  return target.validatedBaseUrl;
}

export async function resolveSafeLocalAiRequestTarget(rawUrl: string): Promise<{
  validatedBaseUrl: string;
  fetchBaseUrl: string;
  hostHeader: string;
}> {
  const validated = validateLocalAiBaseUrl(rawUrl);
  const parsed = new URL(validated);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const hostHeader = parsed.host;

  if (!net.isIP(host) && host !== 'localhost' && !host.endsWith('.localhost')) {
    const resolved = await dns.lookup(host, { all: true }).catch(() => {
      throw new Error(`No se pudo resolver el servidor de IA (${host}).`);
    });
    if (!resolved.length) {
      throw new Error(`No se pudo resolver el servidor de IA (${host}).`);
    }
    for (const record of resolved) {
      if (isBlockedNetworkIp(record.address, { allowLoopback: true, allowUla: true })) {
        throw new Error('El servidor de IA resuelve a una dirección de red bloqueada por seguridad.');
      }
    }
    if (parsed.protocol === 'http:') {
      const pinnedIp = net.isIPv6(resolved[0].address)
        ? `[${resolved[0].address}]`
        : resolved[0].address;
      const portPart = parsed.port ? `:${parsed.port}` : '';
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      return {
        validatedBaseUrl: validated,
        fetchBaseUrl: `${parsed.protocol}//${pinnedIp}${portPart}${cleanPath}`,
        hostHeader,
      };
    }
  }

  return {
    validatedBaseUrl: validated,
    fetchBaseUrl: validated,
    hostHeader,
  };
}

export interface StockAvailabilitySyncResult {
  pausedProductIds: number[];
  restoredProductIds: number[];
}

export async function syncProductsAvailabilityFromStock(
  executor: DbTxLike,
  tenantId: number,
  affectedIngredientIds: number[],
): Promise<StockAvailabilitySyncResult> {
  const cleanIds = Array.from(
    new Set(affectedIngredientIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)),
  );
  if (cleanIds.length === 0) {
    return { pausedProductIds: [], restoredProductIds: [] };
  }

  const touchedRecipes = await executor
    .select({ productId: productRecipes.productId })
    .from(productRecipes)
    .where(and(eq(productRecipes.tenantId, tenantId), inArray(productRecipes.ingredientId, cleanIds)));

  const affectedProductIds = Array.from(new Set(touchedRecipes.map((r) => r.productId)));
  if (affectedProductIds.length === 0) {
    return { pausedProductIds: [], restoredProductIds: [] };
  }

  const [allProductRecipes, productRows] = await Promise.all([
    executor
      .select()
      .from(productRecipes)
      .where(
        and(eq(productRecipes.tenantId, tenantId), inArray(productRecipes.productId, affectedProductIds)),
      ),
    executor
      .select({ id: products.id, isAvailable: products.isAvailable })
      .from(products)
      .where(and(eq(products.tenantId, tenantId), inArray(products.id, affectedProductIds))),
  ]);

  const allNeededIngredientIds = Array.from(new Set(allProductRecipes.map((r) => r.ingredientId)));
  if (allNeededIngredientIds.length === 0) {
    return { pausedProductIds: [], restoredProductIds: [] };
  }

  const ingRows = await executor
    .select({ id: ingredients.id, currentStockMilli: ingredients.currentStockMilli })
    .from(ingredients)
    .where(and(eq(ingredients.tenantId, tenantId), inArray(ingredients.id, allNeededIngredientIds)));

  const stockByIngId = new Map(ingRows.map((i) => [i.id, i.currentStockMilli]));
  const currentAvailByProdId = new Map(productRows.map((p) => [p.id, p.isAvailable]));

  const pausedProductIds: number[] = [];
  const restoredProductIds: number[] = [];

  for (const productId of affectedProductIds) {
    const lines = allProductRecipes.filter((r) => r.productId === productId);
    if (lines.length === 0) continue;

    const hasSufficientStock = lines.every((line) => {
      const stockMilli = stockByIngId.get(line.ingredientId) ?? 0;
      return stockMilli > 0 && stockMilli >= line.quantityMilli;
    });

    const currentlyAvailable = currentAvailByProdId.get(productId);
    if (currentlyAvailable === undefined || currentlyAvailable === hasSufficientStock) continue;

    await executor
      .update(products)
      .set({ isAvailable: hasSufficientStock })
      .where(and(eq(products.id, productId), eq(products.tenantId, tenantId)));

    if (hasSufficientStock) {
      restoredProductIds.push(productId);
    } else {
      pausedProductIds.push(productId);
    }
  }

  return { pausedProductIds, restoredProductIds };
}

export async function adjustOrderInventory(
  executor: DbTxLike,
  tenantId: number,
  orderId: number,
  orderItems: OrderItemJson[],
  direction: 'deduct' | 'restore',
  actorEmail: string,
): Promise<StockAvailabilitySyncResult> {
  if (!Array.isArray(orderItems) || orderItems.length === 0) {
    return { pausedProductIds: [], restoredProductIds: [] };
  }
  const allProductIds = new Set<number>();
  for (const it of orderItems) {
    if (it.productId > 0) allProductIds.add(it.productId);
    if (Array.isArray(it.comboProductIds)) {
      for (const cid of it.comboProductIds) {
        if (Number(cid) > 0) allProductIds.add(Number(cid));
      }
    }
  }
  const productIds = Array.from(allProductIds);
  if (productIds.length === 0) {
    return { pausedProductIds: [], restoredProductIds: [] };
  }

  const recipeRows = await executor
    .select()
    .from(productRecipes)
    .where(and(eq(productRecipes.tenantId, tenantId), inArray(productRecipes.productId, productIds)));

  if (recipeRows.length === 0) {
    return { pausedProductIds: [], restoredProductIds: [] };
  }

  const qtyByIngredient = new Map<number, number>();
  for (const item of orderItems) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const targetIds = [
      item.productId,
      ...(Array.isArray(item.comboProductIds) ? item.comboProductIds : []),
    ];
    for (const pid of targetIds) {
      const lines = recipeRows.filter((r) => r.productId === pid);
      for (const line of lines) {
        qtyByIngredient.set(
          line.ingredientId,
          (qtyByIngredient.get(line.ingredientId) || 0) + line.quantityMilli * qty,
        );
      }
    }
  }

  if (qtyByIngredient.size === 0) {
    return { pausedProductIds: [], restoredProductIds: [] };
  }
  const ingIds = Array.from(qtyByIngredient.keys());
  const ingRows = await executor
    .select()
    .from(ingredients)
    .where(and(eq(ingredients.tenantId, tenantId), inArray(ingredients.id, ingIds)));

  const ingMap = new Map(ingRows.map((i) => [i.id, i]));
  const now = new Date();
  const touchedIngIds: number[] = [];

  for (const [ingId, totalMilli] of qtyByIngredient.entries()) {
    const ing = ingMap.get(ingId);
    if (!ing || totalMilli <= 0) continue;
    const deltaMilli = direction === 'deduct' ? -totalMilli : totalMilli;
    const nextStock = ing.currentStockMilli + deltaMilli;

    await executor
      .update(ingredients)
      .set({ currentStockMilli: nextStock, updatedAt: now })
      .where(and(eq(ingredients.id, ingId), eq(ingredients.tenantId, tenantId)));

    await executor.insert(stockMovements).values({
      tenantId,
      ingredientId: ingId,
      type: direction === 'deduct' ? 'order_deduction' : 'order_restore',
      deltaMilli,
      unitCostCents: ing.costPerUnitCents,
      totalCostCents: Math.round((ing.costPerUnitCents * totalMilli) / 1000),
      supplierName: '',
      notes:
        direction === 'deduct'
          ? `Descuento automático por pedido #${orderId}`
          : `Reintegro automático por anulación de pedido #${orderId}`,
      orderId,
      actorEmail,
    });
    touchedIngIds.push(ingId);
  }

  return syncProductsAvailabilityFromStock(executor, tenantId, touchedIngIds);
}

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  Received: ['Accepted', 'Rejected', 'Cancelled'],
  Accepted: ['InPreparation', 'Cancelled'],
  InPreparation: ['Ready', 'Cancelled'],
  Ready: ['Delivered'],
  Delivered: [],
  Rejected: [],
  Cancelled: [],
};

export const ROLE_ALLOWED_TARGET_STATUS: Record<StaffRole, OrderStatus[]> = {
  restaurant_admin: ['Accepted', 'Rejected', 'InPreparation', 'Ready', 'Delivered', 'Cancelled'],
  waiter: ['Accepted', 'Rejected', 'Delivered', 'Cancelled'],
  kitchen: ['InPreparation', 'Ready'],
};

export async function writeAudit(entry: {
  tenantId: number | null;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values(entry);
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

export function getCurrentYearMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function scrubSensitiveText(raw: string, maxLen: number): string {
  const cleaned = String(raw || '')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(password|secret|apikey|api_key|token)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .trim();
  return cleaned.slice(0, maxLen);
}

export { crypto };
