import { and, asc, eq, lt } from 'drizzle-orm';
import { decryptSecret, encryptSecret } from '../../../server/cryptoSecrets.ts';
import {
  CACHE_KEYS,
  cacheGetJson,
  cacheSetJson,
  invalidateAllTenantsEntitlementsCache,
  invalidateSaasSettingsCache,
  invalidateTenantAiOverrideCache,
  invalidateTenantEntitlementsCache,
  invalidateTenantRagCache,
} from '../../../server/redisCache.ts';
import { db } from '../index.ts';
import {
  auditLogs,
  errorReports,
  passwordResetCodes,
  saasSettings,
  tenants,
  type TenantAiOverrideJson,
} from '../schema.ts';
import type {
  AiMode,
  LocalAiProvider,
  SaasSettingsRecord,
  TenantAiSettingsSnapshot,
} from '../../types.ts';
import {
  normalizeTenantAiOverride,
  serializeSafeTenant,
  serializeSaasSettings,
  validateLocalAiBaseUrl,
  writeAudit,
  type StaffRole,
} from './shared.ts';

export async function getSaasSettings(): Promise<SaasSettingsRecord> {
  const cached = await cacheGetJson<SaasSettingsRecord>(CACHE_KEYS.saasSettings);
  if (cached && cached.brandName !== 'RestIA') {
    return cached;
  }
  const existing = await db.select().from(saasSettings).orderBy(asc(saasSettings.id)).limit(1);
  if (existing[0]) {
    let row = existing[0];
    if (row.brandName === 'RestIA') {
      const [migrated] = await db
        .update(saasSettings)
        .set({ brandName: 'SIBERICA', updatedAt: new Date() })
        .where(eq(saasSettings.id, row.id))
        .returning();
      if (migrated) row = migrated;
    }
    const serialized = serializeSaasSettings(row);
    await cacheSetJson(CACHE_KEYS.saasSettings, serialized, 60);
    return serialized;
  }
  const [created] = await db
    .insert(saasSettings)
    .values({
      brandName: 'SIBERICA',
      supportEmail: '',
      defaultCurrency: 'ARS',
      defaultVatRate: 21,
      defaultPrepMinutes: 15,
      qrSessionTtlHours: 12,
      reservationBlockMinutes: 90,
      maxOrderItemsPerSubmit: 30,
      maintenanceMode: false,
      maintenanceMessage: 'Sistema en mantenimiento programado. Volvemos en instantes.',
      errorCaptureConsoleEnabled: true,
      auditRetentionDays: 90,
      aiEnabled: true,
      aiMode: 'online',
      onlineChatModel: 'gemini-4-hydrogen',
      onlineFallbackModel: 'gemini-3.1-flash-lite',
      onlineEmbeddingModel: 'gemini-embedding-2',
      localProvider: 'ollama',
      localBaseUrl: 'http://127.0.0.1:11434',
      localChatModel: 'qwen3.5:9b',
      localEmbeddingModel: 'qwen3.5:9b',
      localRequestTimeoutMs: 180000,
      ragTopKQr: 6,
      ragTopKAdmin: 7,
      systemVersion: '1.0.0',
      systemVersionNotes: 'Versión inicial del sistema.',
      updatedByEmail: 'system',
    })
    .returning();
  const serialized = serializeSaasSettings(created);
  await cacheSetJson(CACHE_KEYS.saasSettings, serialized, 60);
  return serialized;
}

export async function updateSaasSettings(
  actor: { uid: string; email: string },
  input: Partial<Omit<SaasSettingsRecord, 'id' | 'updatedByEmail' | 'updatedAt'>> & {
    smtpPass?: string;
    whatsappAccessToken?: string;
    saasMpAccessToken?: string;
    saasMpWebhookSecret?: string;
  },
): Promise<SaasSettingsRecord> {
  const [currentRow] = await db.select().from(saasSettings).orderBy(asc(saasSettings.id)).limit(1);
  const current = currentRow ? serializeSaasSettings(currentRow) : await getSaasSettings();

  const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Math.round(Number(val));
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, num));
  };

  const brandName = String(input.brandName ?? current.brandName).trim().slice(0, 60) || 'SIBERICA';
  const supportEmail = String(input.supportEmail ?? current.supportEmail).trim().slice(0, 120);
  const defaultCurrency =
    String(input.defaultCurrency ?? current.defaultCurrency).trim().toUpperCase().slice(0, 8) ||
    'ARS';
  const defaultVatRate = clampInt(input.defaultVatRate, current.defaultVatRate, 0, 35);
  const defaultPrepMinutes = clampInt(input.defaultPrepMinutes, current.defaultPrepMinutes, 1, 180);
  const qrSessionTtlHours = clampInt(input.qrSessionTtlHours, current.qrSessionTtlHours, 1, 48);
  const reservationBlockMinutes = clampInt(
    input.reservationBlockMinutes,
    current.reservationBlockMinutes,
    15,
    360,
  );
  const maxOrderItemsPerSubmit = clampInt(
    input.maxOrderItemsPerSubmit,
    current.maxOrderItemsPerSubmit,
    1,
    100,
  );
  const maintenanceMode =
    typeof input.maintenanceMode === 'boolean' ? input.maintenanceMode : current.maintenanceMode;
  const maintenanceMessage =
    String(input.maintenanceMessage ?? current.maintenanceMessage).trim().slice(0, 300) ||
    'Sistema en mantenimiento programado. Volvemos en instantes.';
  const errorCaptureConsoleEnabled =
    typeof input.errorCaptureConsoleEnabled === 'boolean'
      ? input.errorCaptureConsoleEnabled
      : current.errorCaptureConsoleEnabled;
  const auditRetentionDays = clampInt(
    input.auditRetentionDays,
    current.auditRetentionDays,
    7,
    3650,
  );

  const aiEnabled = typeof input.aiEnabled === 'boolean' ? input.aiEnabled : current.aiEnabled;
  const aiMode: AiMode = (input.aiMode ?? current.aiMode) === 'local' ? 'local' : 'online';

  const onlineChatModel =
    String(input.onlineChatModel ?? current.onlineChatModel).trim().slice(0, 100) ||
    'gemini-4-hydrogen';
  const onlineFallbackModel =
    String(input.onlineFallbackModel ?? current.onlineFallbackModel).trim().slice(0, 100) ||
    'gemini-3.1-flash-lite';
  const onlineEmbeddingModel =
    String(input.onlineEmbeddingModel ?? current.onlineEmbeddingModel).trim().slice(0, 100) ||
    'gemini-embedding-2';

  const localProvider: LocalAiProvider =
    (input.localProvider ?? current.localProvider) === 'openai_compatible'
      ? 'openai_compatible'
      : 'ollama';
  const localBaseUrl = validateLocalAiBaseUrl(String(input.localBaseUrl ?? current.localBaseUrl));
  const localChatModel =
    String(input.localChatModel ?? current.localChatModel).trim().slice(0, 120) || 'qwen3.5:9b';
  const localEmbeddingModel =
    String(input.localEmbeddingModel ?? current.localEmbeddingModel).trim().slice(0, 120) ||
    localChatModel;
  const localRequestTimeoutMs = clampInt(
    input.localRequestTimeoutMs,
    current.localRequestTimeoutMs,
    5000,
    600000,
  );
  const ragTopKQr = clampInt(input.ragTopKQr, current.ragTopKQr, 2, 20);
  const ragTopKAdmin = clampInt(input.ragTopKAdmin, current.ragTopKAdmin, 2, 20);

  const smtpHost = String(input.smtpHost ?? currentRow?.smtpHost ?? '').trim().slice(0, 160);
  const smtpPort = clampInt(input.smtpPort, currentRow?.smtpPort ?? 587, 1, 65535);
  const smtpSecure =
    smtpPort === 465
      ? true
      : smtpPort === 587
        ? false
        : typeof input.smtpSecure === 'boolean'
          ? input.smtpSecure
          : Boolean(currentRow?.smtpSecure);
  const smtpUser = String(input.smtpUser ?? currentRow?.smtpUser ?? '').trim().slice(0, 160);
  const incomingSmtpPass =
    input.smtpPass !== undefined && input.smtpPass.trim() !== ''
      ? input.smtpPass.trim().slice(0, 260)
      : decryptSecret(currentRow?.smtpPass);
  const normalizedSmtpPass =
    smtpHost.toLowerCase().includes('gmail.com') ||
    /^[a-z]{4}(\s+[a-z]{4}){3}$/i.test(incomingSmtpPass)
      ? incomingSmtpPass.replace(/\s+/g, '')
      : incomingSmtpPass;
  const smtpPass = encryptSecret(normalizedSmtpPass);
  const smtpFromEmail = String(input.smtpFromEmail ?? currentRow?.smtpFromEmail ?? '')
    .trim()
    .slice(0, 160);
  const smtpReplyTo = String(input.smtpReplyTo ?? currentRow?.smtpReplyTo ?? '')
    .trim()
    .slice(0, 160);
  const whatsappPhoneNumberId = String(
    input.whatsappPhoneNumberId ?? currentRow?.whatsappPhoneNumberId ?? '',
  )
    .trim()
    .slice(0, 120);
  const whatsappAccessToken = encryptSecret(
    input.whatsappAccessToken !== undefined && input.whatsappAccessToken.trim() !== ''
      ? input.whatsappAccessToken.trim().slice(0, 500)
      : decryptSecret(currentRow?.whatsappAccessToken),
  );
  const saasMpPublicKey = String(input.saasMpPublicKey ?? currentRow?.saasMpPublicKey ?? '')
    .trim()
    .slice(0, 180);
  const saasMpAccessToken = encryptSecret(
    input.saasMpAccessToken !== undefined && input.saasMpAccessToken.trim() !== ''
      ? input.saasMpAccessToken.trim().slice(0, 500)
      : decryptSecret(currentRow?.saasMpAccessToken),
  );
  const saasMpWebhookSecret = encryptSecret(
    input.saasMpWebhookSecret !== undefined && input.saasMpWebhookSecret.trim() !== ''
      ? input.saasMpWebhookSecret.trim().slice(0, 300)
      : decryptSecret(currentRow?.saasMpWebhookSecret),
  );
  const autoBillingEnabled =
    typeof input.autoBillingEnabled === 'boolean'
      ? input.autoBillingEnabled
      : currentRow?.autoBillingEnabled ?? true;

  const rawVersion =
    input.systemVersion !== undefined
      ? String(input.systemVersion).trim()
      : current.systemVersion || '1.0.0';
  if (!/^[0-9A-Za-z._-]{1,32}$/.test(rawVersion)) {
    throw new Error(
      'El número de versión debe tener entre 1 y 32 caracteres alfanuméricos o puntos (ej: 1.2.0).',
    );
  }
  const systemVersion = rawVersion;
  const systemVersionNotes =
    input.systemVersionNotes !== undefined
      ? String(input.systemVersionNotes).trim().slice(0, 300)
      : current.systemVersionNotes || '';
  const versionChanged = systemVersion !== current.systemVersion;

  const [updated] = await db
    .update(saasSettings)
    .set({
      brandName,
      supportEmail,
      defaultCurrency,
      defaultVatRate,
      defaultPrepMinutes,
      qrSessionTtlHours,
      reservationBlockMinutes,
      maxOrderItemsPerSubmit,
      maintenanceMode,
      maintenanceMessage,
      errorCaptureConsoleEnabled,
      auditRetentionDays,
      aiEnabled,
      aiMode,
      onlineChatModel,
      onlineFallbackModel,
      onlineEmbeddingModel,
      localProvider,
      localBaseUrl,
      localChatModel,
      localEmbeddingModel,
      localRequestTimeoutMs,
      ragTopKQr,
      ragTopKAdmin,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpUser,
      smtpPass,
      smtpFromEmail,
      smtpReplyTo,
      whatsappPhoneNumberId,
      whatsappAccessToken,
      saasMpPublicKey,
      saasMpAccessToken,
      saasMpWebhookSecret,
      autoBillingEnabled,
      systemVersion,
      systemVersionNotes,
      systemVersionUpdatedAt: versionChanged
        ? new Date()
        : currentRow?.systemVersionUpdatedAt || new Date(),
      updatedByEmail: actor.email,
      updatedAt: new Date(),
    })
    .where(eq(saasSettings.id, current.id))
    .returning();

  await invalidateSaasSettingsCache();
  if (versionChanged) {
    await invalidateAllTenantsEntitlementsCache();
  }

  await writeAudit({
    tenantId: null,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'global_owner',
    action: 'SAAS_SETTINGS_UPDATED',
    entityType: 'SaasSettings',
    entityId: String(updated.id),
    details: `Configuración global actualizada (Versión: v${systemVersion} · IA: ${aiMode.toUpperCase()}).`,
  });

  return serializeSaasSettings(updated);
}

export async function updateOwnerSystemVersion(
  actor: { uid: string; email: string },
  input: { systemVersion: string; systemVersionNotes?: string },
): Promise<SaasSettingsRecord> {
  const cleanVersion = String(input.systemVersion || '').trim();
  if (!/^[0-9A-Za-z._-]{1,32}$/.test(cleanVersion)) {
    throw new Error(
      'Ingresá un número de versión válido (ej: 1.0.1 o 2.1.0, máx. 32 caracteres sin espacios).',
    );
  }
  const cleanNotes = String(input.systemVersionNotes ?? '').trim().slice(0, 300);
  const current = await getSaasSettings();
  const now = new Date();

  const [updated] = await db
    .update(saasSettings)
    .set({
      systemVersion: cleanVersion,
      systemVersionNotes: cleanNotes,
      systemVersionUpdatedAt: now,
      updatedByEmail: actor.email,
      updatedAt: now,
    })
    .where(eq(saasSettings.id, current.id))
    .returning();

  await invalidateSaasSettingsCache();
  await invalidateAllTenantsEntitlementsCache();

  await writeAudit({
    tenantId: null,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'global_owner',
    action: 'SAAS_VERSION_PUBLISHED',
    entityType: 'SaasSettings',
    entityId: String(updated.id),
    details: `Nueva versión del sistema publicada: v${cleanVersion}${cleanNotes ? ` · ${cleanNotes}` : ''}.`,
  });

  return serializeSaasSettings(updated);
}

export async function acknowledgeTenantVersion(actor: {
  uid: string;
  email: string;
  role: StaffRole;
  tenantId: number;
}) {
  const settings = await getSaasSettings();
  const targetVersion = settings.systemVersion || '1.0.0';

  const [updated] = await db
    .update(tenants)
    .set({ appVersion: targetVersion })
    .where(eq(tenants.id, actor.tenantId))
    .returning();

  if (!updated) {
    throw new Error('Restaurante no encontrado.');
  }

  await invalidateTenantEntitlementsCache(actor.tenantId);

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'TENANT_VERSION_UPDATED',
    entityType: 'Tenant',
    entityId: String(updated.id),
    details: `Restaurante "${updated.name}" actualizado a la versión del sistema v${targetVersion}.`,
  });

  return {
    appVersion: updated.appVersion,
    systemVersion: targetVersion,
    systemVersionNotes: settings.systemVersionNotes,
    updatedAt: new Date().toISOString(),
    tenant: serializeSafeTenant(updated),
  };
}

export async function purgeExpiredLogsByRetention(overrideDays?: number) {
  const settings = await getSaasSettings();
  const rawDays = overrideDays !== undefined ? Number(overrideDays) : settings.auditRetentionDays;
  const retentionDays = Math.max(1, Math.min(3650, Math.round(Number(rawDays) || 90)));
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60_000);
  const resetCodeCutoff = new Date(Date.now() - 7 * 24 * 60 * 60_000);

  const [deletedAudits, deletedReports] = await Promise.all([
    db
      .delete(auditLogs)
      .where(lt(auditLogs.timestamp, cutoff))
      .returning({ id: auditLogs.id }),
    db
      .delete(errorReports)
      .where(and(eq(errorReports.status, 'resolved'), lt(errorReports.createdAt, cutoff)))
      .returning({ id: errorReports.id }),
    db
      .delete(passwordResetCodes)
      .where(lt(passwordResetCodes.expiresAt, resetCodeCutoff)),
  ]);

  return {
    retentionDays,
    cutoffIso: cutoff.toISOString(),
    deletedAuditLogs: deletedAudits.length,
    deletedErrorReports: deletedReports.length,
  };
}

export interface SchedulerStateSnapshot {
  id: number;
  autoBillingEnabled: boolean;
  auditRetentionDays: number;
  lastBillingRunAt: Date | string | null;
  lastPurgeRunAt: Date | string | null;
}

export async function getSchedulerStateSnapshot(): Promise<SchedulerStateSnapshot | null> {
  const [row] = await db
    .select({
      id: saasSettings.id,
      autoBillingEnabled: saasSettings.autoBillingEnabled,
      auditRetentionDays: saasSettings.auditRetentionDays,
      lastBillingRunAt: saasSettings.lastBillingRunAt,
      lastPurgeRunAt: saasSettings.lastPurgeRunAt,
    })
    .from(saasSettings)
    .limit(1);
  return row ?? null;
}

export async function markSchedulerBillingRunAt(settingsId: number, at: Date): Promise<void> {
  await db.update(saasSettings).set({ lastBillingRunAt: at }).where(eq(saasSettings.id, settingsId));
}

export async function markSchedulerPurgeRunAt(settingsId: number, at: Date): Promise<void> {
  await db.update(saasSettings).set({ lastPurgeRunAt: at }).where(eq(saasSettings.id, settingsId));
}

export function resolveEffectiveAiSettings(
  globalSettings: SaasSettingsRecord,
  tenantOverride: TenantAiOverrideJson | null | undefined,
): SaasSettingsRecord & {
  effectiveScope: 'global' | 'tenant';
  tenantOverride: TenantAiOverrideJson | null;
} {
  const normalized = normalizeTenantAiOverride(tenantOverride);
  if (!normalized || normalized.mode === 'inherit') {
    return {
      ...globalSettings,
      effectiveScope: 'global',
      tenantOverride: null,
    };
  }

  let safeLocalBaseUrl = globalSettings.localBaseUrl;
  if (normalized.localBaseUrl) {
    try {
      safeLocalBaseUrl = validateLocalAiBaseUrl(normalized.localBaseUrl);
    } catch {
      safeLocalBaseUrl = globalSettings.localBaseUrl;
    }
  }

  return {
    ...globalSettings,
    aiEnabled:
      typeof normalized.aiEnabled === 'boolean' ? normalized.aiEnabled : globalSettings.aiEnabled,
    aiMode: normalized.mode,
    onlineChatModel: normalized.onlineChatModel || globalSettings.onlineChatModel,
    onlineFallbackModel: normalized.onlineFallbackModel || globalSettings.onlineFallbackModel,
    onlineEmbeddingModel: normalized.onlineEmbeddingModel || globalSettings.onlineEmbeddingModel,
    localProvider: normalized.localProvider || globalSettings.localProvider,
    localBaseUrl: safeLocalBaseUrl,
    localChatModel: normalized.localChatModel || globalSettings.localChatModel,
    localEmbeddingModel: normalized.localEmbeddingModel || globalSettings.localEmbeddingModel,
    localRequestTimeoutMs:
      normalized.localRequestTimeoutMs ?? globalSettings.localRequestTimeoutMs,
    effectiveScope: 'tenant',
    tenantOverride: normalized,
  };
}

export async function getTenantAiOverride(
  tenantId: number,
): Promise<TenantAiOverrideJson | null> {
  if (!Number.isInteger(tenantId) || tenantId <= 0) return null;
  const cacheKey = CACHE_KEYS.tenantAiOverride(tenantId);
  const cached = await cacheGetJson<{ override: TenantAiOverrideJson | null }>(cacheKey);
  if (cached && 'override' in cached) {
    return normalizeTenantAiOverride(cached.override);
  }
  const [row] = await db
    .select({ aiOverrideJson: tenants.aiOverrideJson })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  const normalized = normalizeTenantAiOverride(row?.aiOverrideJson);
  await cacheSetJson(cacheKey, { override: normalized }, 60);
  return normalized;
}

export async function getEffectiveAiSettingsForTenant(
  tenantId?: number | null,
): Promise<
  SaasSettingsRecord & {
    effectiveScope: 'global' | 'tenant';
    tenantOverride: TenantAiOverrideJson | null;
  }
> {
  const globalSettings = await getSaasSettings();
  if (!tenantId || !Number.isInteger(tenantId) || tenantId <= 0) {
    return resolveEffectiveAiSettings(globalSettings, null);
  }
  const override = await getTenantAiOverride(tenantId);
  return resolveEffectiveAiSettings(globalSettings, override);
}

export async function getTenantAiSettingsSnapshot(
  tenantId: number,
): Promise<TenantAiSettingsSnapshot> {
  const [tenantRow] = await db
    .select({
      id: tenants.id,
      name: tenants.name,
      aiOverrideJson: tenants.aiOverrideJson,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  if (!tenantRow) {
    throw new Error('Restaurante no encontrado.');
  }

  const globalSettings = await getSaasSettings();
  const normalized = normalizeTenantAiOverride(tenantRow.aiOverrideJson);
  const effective = resolveEffectiveAiSettings(globalSettings, normalized);

  return {
    tenantId: tenantRow.id,
    tenantName: tenantRow.name,
    override: normalized,
    globalSettings,
    effectiveSettings: {
      ...effective,
      effectiveScope: effective.effectiveScope,
    },
  };
}

export async function updateTenantAiOverride(
  actor: { uid: string; email: string },
  tenantId: number,
  input: Partial<TenantAiOverrideJson> | null | undefined,
): Promise<{
  tenant: ReturnType<typeof serializeSafeTenant>;
  snapshot: TenantAiSettingsSnapshot;
}> {
  const [existing] = await db
    .select({
      id: tenants.id,
      name: tenants.name,
      aiOverrideJson: tenants.aiOverrideJson,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  if (!existing) {
    throw new Error('Restaurante no encontrado.');
  }

  const globalSettings = await getSaasSettings();
  const prev = normalizeTenantAiOverride(existing.aiOverrideJson);
  const rawMode = String(input?.mode || 'inherit').trim();
  if (rawMode !== 'inherit' && rawMode !== 'online' && rawMode !== 'local') {
    throw new Error('Modo de IA por restaurante inválido.');
  }

  let nextOverride: TenantAiOverrideJson | null = null;
  if (rawMode !== 'inherit') {
    const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
      const num = Math.round(Number(val));
      if (!Number.isFinite(num)) return fallback;
      return Math.max(min, Math.min(max, num));
    };

    const aiEnabled =
      typeof input?.aiEnabled === 'boolean'
        ? input.aiEnabled
        : typeof prev?.aiEnabled === 'boolean'
          ? prev.aiEnabled
          : globalSettings.aiEnabled;

    if (rawMode === 'local') {
      const localProvider: LocalAiProvider =
        (input?.localProvider ?? prev?.localProvider ?? globalSettings.localProvider) ===
        'openai_compatible'
          ? 'openai_compatible'
          : 'ollama';
      const localBaseUrl = validateLocalAiBaseUrl(
        String(input?.localBaseUrl ?? prev?.localBaseUrl ?? globalSettings.localBaseUrl),
      );
      const localChatModel =
        String(input?.localChatModel ?? prev?.localChatModel ?? globalSettings.localChatModel)
          .trim()
          .slice(0, 120) || globalSettings.localChatModel;
      const localEmbeddingModel =
        String(
          input?.localEmbeddingModel ??
            prev?.localEmbeddingModel ??
            globalSettings.localEmbeddingModel,
        )
          .trim()
          .slice(0, 120) || localChatModel;
      const localRequestTimeoutMs = clampInt(
        input?.localRequestTimeoutMs,
        prev?.localRequestTimeoutMs ?? globalSettings.localRequestTimeoutMs,
        5000,
        600000,
      );

      nextOverride = {
        mode: 'local',
        aiEnabled,
        localProvider,
        localBaseUrl,
        localChatModel,
        localEmbeddingModel,
        localRequestTimeoutMs,
        updatedByEmail: actor.email,
        updatedAt: new Date().toISOString(),
      };
    } else {
      const onlineChatModel =
        String(
          input?.onlineChatModel ?? prev?.onlineChatModel ?? globalSettings.onlineChatModel,
        )
          .trim()
          .slice(0, 100) || globalSettings.onlineChatModel;
      const onlineFallbackModel =
        String(
          input?.onlineFallbackModel ??
            prev?.onlineFallbackModel ??
            globalSettings.onlineFallbackModel,
        )
          .trim()
          .slice(0, 100) || globalSettings.onlineFallbackModel;
      const onlineEmbeddingModel =
        String(
          input?.onlineEmbeddingModel ??
            prev?.onlineEmbeddingModel ??
            globalSettings.onlineEmbeddingModel,
        )
          .trim()
          .slice(0, 100) || globalSettings.onlineEmbeddingModel;

      nextOverride = {
        mode: 'online',
        aiEnabled,
        onlineChatModel,
        onlineFallbackModel,
        onlineEmbeddingModel,
        updatedByEmail: actor.email,
        updatedAt: new Date().toISOString(),
      };
    }
  }

  const [updated] = await db
    .update(tenants)
    .set({ aiOverrideJson: nextOverride })
    .where(eq(tenants.id, tenantId))
    .returning();

  await Promise.all([
    invalidateTenantAiOverrideCache(tenantId),
    invalidateTenantRagCache(tenantId),
    invalidateTenantEntitlementsCache(tenantId),
  ]);

  const effectiveSummary = !nextOverride
    ? 'Heredar Global SaaS'
    : !nextOverride.aiEnabled
      ? `Deshabilitada para este local (${nextOverride.mode.toUpperCase()})`
      : nextOverride.mode === 'local'
        ? `LOCAL (${nextOverride.localChatModel} @ ${nextOverride.localBaseUrl})`
        : `ONLINE (${nextOverride.onlineChatModel})`;

  await writeAudit({
    tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'global_owner',
    action: 'TENANT_AI_SETTINGS_UPDATED',
    entityType: 'Tenant',
    entityId: String(tenantId),
    details: `Configuración de IA dedicada para "${existing.name}": ${effectiveSummary}.`,
  });

  const snapshot = await getTenantAiSettingsSnapshot(tenantId);
  return {
    tenant: serializeSafeTenant(updated),
    snapshot,
  };
}

