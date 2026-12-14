import {
  Activity,
  Bot,
  Building2,
  CheckCircle2,
  Cpu,
  CreditCard,
  Globe,
  Layers,
  Lock,
  Mail,
  RefreshCw,
  Save,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type {
  AiConnectionTestResult,
  AiMode,
  LocalAiProvider,
  MessageDeliveryRecord,
  OwnerAuthStatus,
  SaasSettingsRecord,
  TenantAiOverrideMode,
  TenantAiSettingsSnapshot,
} from '../types.ts';
import { InlineErrorAlert } from './ErrorReporterProvider.tsx';

interface OwnerSaasSettingsModalProps {
  open: boolean;
  onClose: () => void;
  initialOwnerToken?: string | null;
  tenantId?: number | null;
  tenantName?: string | null;
  onSaved?: (settings: SaasSettingsRecord) => void;
  onTenantAiSaved?: (snapshot: TenantAiSettingsSnapshot) => void;
}

type ConfigTab = 'ai' | 'operations' | 'channels' | 'security';
type ConfigScope = 'tenant' | 'global';

interface TenantAiDraft {
  mode: TenantAiOverrideMode;
  aiEnabled: boolean;
  onlineChatModel: string;
  onlineFallbackModel: string;
  onlineEmbeddingModel: string;
  localProvider: LocalAiProvider;
  localBaseUrl: string;
  localChatModel: string;
  localEmbeddingModel: string;
  localRequestTimeoutMs: number;
}

const ONLINE_CHAT_PRESETS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
];

const ONLINE_EMBEDDING_PRESETS = ['gemini-embedding-2', 'gemini-embedding-001'];

const LOCAL_MODEL_SUGGESTIONS = [
  'qwen3.5:9b',
  'qwen2.5:7b',
  'llama3.2',
  'nomic-embed-text',
  'mxbai-embed-large',
  'bge-m3',
  'lexical-rag-384',
];

export function OwnerSaasSettingsModal({
  open,
  onClose,
  initialOwnerToken = null,
  tenantId = null,
  tenantName = null,
  onSaved,
  onTenantAiSaved,
}: OwnerSaasSettingsModalProps) {
  const hasTenantContext = Boolean(tenantId && tenantId > 0);
  const [ownerToken, setOwnerToken] = useState<string | null>(initialOwnerToken);
  const [authStatus, setAuthStatus] = useState<OwnerAuthStatus | null>(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [configScope, setConfigScope] = useState<ConfigScope>(
    hasTenantContext ? 'tenant' : 'global',
  );
  const [activeTab, setActiveTab] = useState<ConfigTab>('ai');
  const [settings, setSettings] = useState<SaasSettingsRecord | null>(null);
  const [savedSnapshotJson, setSavedSnapshotJson] = useState<string>('');
  const [tenantSnapshot, setTenantSnapshot] = useState<TenantAiSettingsSnapshot | null>(null);
  const [tenantDraft, setTenantDraft] = useState<TenantAiDraft | null>(null);
  const [savedTenantDraftJson, setSavedTenantDraftJson] = useState<string>('');
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const [detectedOllamaModels, setDetectedOllamaModels] = useState<string[]>([]);
  const [detectingModels, setDetectingModels] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [testResult, setTestResult] = useState<AiConnectionTestResult | null>(null);
  const [purgingLogs, setPurgingLogs] = useState(false);
  const [runningScheduler, setRunningScheduler] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpTestEmail, setSmtpTestEmail] = useState('');
  const [messagingLogs, setMessagingLogs] = useState<MessageDeliveryRecord[]>([]);
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [saasMpAccessTokenInput, setSaasMpAccessTokenInput] = useState('');
  const [saasMpWebhookSecretInput, setSaasMpWebhookSecretInput] = useState('');

  // Sync external owner token when opened from OwnerApp; require fresh password when opened from Admin
  useEffect(() => {
    if (open) {
      setOwnerToken(initialOwnerToken || null);
      setConfigScope(tenantId && tenantId > 0 ? 'tenant' : 'global');
      setActiveTab('ai');
      setErrorMsg(null);
      setFeedbackMsg(null);
      setAuthError(null);
      setTestResult(null);
    } else if (!initialOwnerToken) {
      // Lock immediately when closing from Admin
      setOwnerToken(null);
      setAuthPassword('');
      setAuthConfirmPassword('');
      setSettings(null);
      setTenantSnapshot(null);
      setTenantDraft(null);
      setSmtpPassInput('');
      setSaasMpAccessTokenInput('');
      setSaasMpWebhookSecretInput('');
    }
  }, [open, initialOwnerToken, tenantId]);

  const buildTenantDraftFromSnapshot = (snap: TenantAiSettingsSnapshot): TenantAiDraft => {
    const ov = snap.override;
    const g = snap.globalSettings;
    return {
      mode: ov?.mode || 'inherit',
      aiEnabled: typeof ov?.aiEnabled === 'boolean' ? ov.aiEnabled : g.aiEnabled,
      onlineChatModel: ov?.onlineChatModel || g.onlineChatModel,
      onlineFallbackModel: ov?.onlineFallbackModel || g.onlineFallbackModel,
      onlineEmbeddingModel: ov?.onlineEmbeddingModel || g.onlineEmbeddingModel,
      localProvider: ov?.localProvider || g.localProvider,
      localBaseUrl: ov?.localBaseUrl || g.localBaseUrl,
      localChatModel: ov?.localChatModel || g.localChatModel,
      localEmbeddingModel: ov?.localEmbeddingModel || g.localEmbeddingModel,
      localRequestTimeoutMs: ov?.localRequestTimeoutMs ?? g.localRequestTimeoutMs,
    };
  };

  const checkAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/owner/auth/status');
      const data = (await res.json()) as OwnerAuthStatus;
      if (res.ok) setAuthStatus(data);
    } catch {
      setAuthStatus({ configured: true, envControlled: false });
    }
  }, []);

  const loadSettings = useCallback(
    async (token: string) => {
      setLoadingSettings(true);
      setErrorMsg(null);
      try {
        const requests: Promise<Response>[] = [
          fetch('/api/owner/settings', {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch('/api/owner/messaging/logs', {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ];
        if (tenantId && tenantId > 0) {
          requests.push(
            fetch(`/api/owner/tenants/${tenantId}/ai-settings`, {
              headers: { Authorization: `Bearer ${token}` },
            }),
          );
        }

        const [res, logsRes, tenantRes] = await Promise.all(requests);
        const data = await res.json();
        if (res.status === 401) {
          setOwnerToken(null);
          throw new Error(data.error || 'Sesión de Owner expirada.');
        }
        if (!res.ok) {
          throw new Error(data.error || 'No se pudo cargar la configuración del SaaS.');
        }
        const loaded = data.settings as SaasSettingsRecord;
        setSettings(loaded);
        setSavedSnapshotJson(JSON.stringify(loaded));
        if (logsRes.ok) {
          const logsData = await logsRes.json();
          setMessagingLogs(logsData.deliveries || []);
        }
        if (tenantRes) {
          const tenantData = await tenantRes.json();
          if (!tenantRes.ok) {
            throw new Error(
              tenantData.error || 'No se pudo cargar la configuración IA del restaurante.',
            );
          }
          const snap = tenantData as TenantAiSettingsSnapshot;
          setTenantSnapshot(snap);
          const draft = buildTenantDraftFromSnapshot(snap);
          setTenantDraft(draft);
          setSavedTenantDraftJson(JSON.stringify(draft));
        } else {
          setTenantSnapshot(null);
          setTenantDraft(null);
          setSavedTenantDraftJson('');
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Error cargando parámetros globales.');
      } finally {
        setLoadingSettings(false);
      }
    },
    [tenantId],
  );

  useEffect(() => {
    if (!open) return;
    if (!ownerToken) {
      void checkAuthStatus();
    } else {
      void loadSettings(ownerToken);
    }
  }, [open, ownerToken, checkAuthStatus, loadSettings]);

  if (!open) return null;

  const handleOwnerLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const isSetup = authStatus && !authStatus.configured;
    if (isSetup && authPassword !== authConfirmPassword) {
      setAuthError('Las contraseñas no coinciden.');
      return;
    }

    setAuthLoading(true);
    try {
      const endpoint = isSetup ? '/api/owner/auth/setup' : '/api/owner/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: authEmail.trim(),
          password: authPassword,
          ephemeral: !initialOwnerToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Contraseña de Owner incorrecta.');
      }
      setOwnerToken(data.token);
      setAuthPassword('');
      setAuthConfirmPassword('');
      if (isSetup) setAuthStatus({ configured: true, envControlled: false });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Error validando contraseña de Owner.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleDetectOllamaModels = async (overrideBaseUrl?: string) => {
    if (!ownerToken || !settings) return;
    const baseUrlToQuery = overrideBaseUrl ?? settings.localBaseUrl;
    setDetectingModels(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/owner/settings/ollama-models', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({ baseUrl: baseUrlToQuery }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo consultar el servidor IA local.');
      const models = Array.isArray(data.models) ? (data.models as string[]) : [];
      setDetectedOllamaModels(models);
      if (models.length === 0) {
        setFeedbackMsg(
          'El servidor IA local respondió correctamente pero no tiene modelos descargados aún.',
        );
      } else {
        setFeedbackMsg(`Modelos detectados (${models.length}): ${models.join(', ')}`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error conectando con el servidor IA local.');
    } finally {
      setDetectingModels(false);
    }
  };

  const handleTestAiConnection = async (customOverrides?: Partial<SaasSettingsRecord>) => {
    if (!ownerToken || !settings) return;
    setTestingAi(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    setTestResult(null);
    try {
      const payloadToTest = customOverrides ? { ...settings, ...customOverrides } : settings;
      const res = await fetch('/api/owner/settings/test-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify(payloadToTest),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falló la prueba de conexión IA.');
      setTestResult(data.result as AiConnectionTestResult);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error probando la conexión de IA.');
    } finally {
      setTestingAi(false);
    }
  };

  const handlePurgeLogs = async () => {
    if (!ownerToken || !settings) return;
    setPurgingLogs(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/owner/maintenance/purge-logs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({ retentionDays: settings.auditRetentionDays }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo ejecutar la depuración de registros.');
      setFeedbackMsg(
        `Depuración completada (${data.retentionDays} días de retención): ${data.deletedAuditLogs} auditorías y ${data.deletedErrorReports} reportes antiguos eliminados.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error ejecutando depuración de registros.');
    } finally {
      setPurgingLogs(false);
    }
  };

  const handleTestSmtp = async () => {
    if (!ownerToken) return;
    setTestingSmtp(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const smtpOverride = settings
        ? {
            smtpHost: settings.smtpHost,
            smtpPort: settings.smtpPort,
            smtpSecure: settings.smtpSecure,
            smtpUser: settings.smtpUser,
            smtpFromEmail: settings.smtpFromEmail,
            smtpReplyTo: settings.smtpReplyTo,
            ...(smtpPassInput.trim() ? { smtpPass: smtpPassInput.trim() } : {}),
          }
        : undefined;
      const res = await fetch('/api/owner/messaging/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          recipient: smtpTestEmail || settings?.supportEmail || authEmail,
          smtpOverride,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error enviando prueba de correo.');
      const result = data.result as
        | { status?: string; providerMessageId?: string; errorMessage?: string }
        | undefined;
      if (result?.status === 'sent') {
        setFeedbackMsg(
          `Correo de prueba enviado correctamente (ID: ${result.providerMessageId || 'ok'}).`,
        );
      } else if (result?.status === 'simulated') {
        setErrorMsg(
          result.errorMessage ||
            'Envío en modo prueba: faltan servidor, usuario o contraseña de correo.',
        );
      } else {
        setErrorMsg(
          `Falló el envío de prueba: ${result?.errorMessage || 'Revisá credenciales, puerto o cifrado.'}`,
        );
      }
      const logsRes = await fetch('/api/owner/messaging/logs', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      if (logsRes.ok) {
        const logsData = await logsRes.json();
        setMessagingLogs(logsData.deliveries || []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error probando el envío de correo.');
    } finally {
      setTestingSmtp(false);
    }
  };

  const handleRunSchedulerNow = async () => {
    if (!ownerToken) return;
    setRunningScheduler(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/owner/maintenance/run-scheduler', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error ejecutando tareas automáticas.');
      setFeedbackMsg(
        `Ciclo automático ejecutado: Cobros=${data.result?.ranBilling ? 'Sí' : 'No'}, Depuración=${data.result?.ranPurge ? 'Sí' : 'No'}.`,
      );
      await loadSettings(ownerToken);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error ejecutando tareas automáticas.');
    } finally {
      setRunningScheduler(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!ownerToken || !settings) return;

    if (configScope === 'tenant' && tenantId && tenantDraft) {
      setSaving(true);
      setErrorMsg(null);
      setFeedbackMsg(null);
      try {
        const res = await fetch(`/api/owner/tenants/${tenantId}/ai-settings`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify(tenantDraft),
        });
        const data = await res.json();
        if (res.status === 401) {
          setOwnerToken(null);
          throw new Error(data.error || 'Sesión de Owner expirada.');
        }
        if (!res.ok) {
          throw new Error(data.error || 'No se pudo guardar la configuración IA del restaurante.');
        }
        const savedSnap = data as TenantAiSettingsSnapshot;
        setTenantSnapshot(savedSnap);
        const nextDraft = buildTenantDraftFromSnapshot(savedSnap);
        setTenantDraft(nextDraft);
        setSavedTenantDraftJson(JSON.stringify(nextDraft));
        const targetLabel = savedSnap.tenantName || tenantName || `Local #${tenantId}`;
        setFeedbackMsg(
          nextDraft.mode === 'inherit'
            ? `"${targetLabel}" volvió a heredar la configuración global del SaaS.`
            : !nextDraft.aiEnabled
              ? `IA deshabilitada únicamente para "${targetLabel}". Los demás locales no fueron modificados.`
              : `Motor IA dedicado guardado únicamente para "${targetLabel}": ${
                  nextDraft.mode === 'local'
                    ? `LOCAL (${nextDraft.localChatModel} @ ${nextDraft.localBaseUrl})`
                    : `NUBE (${nextDraft.onlineChatModel})`
                }.`,
        );
        onTenantAiSaved?.(savedSnap);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Error guardando configuración IA del restaurante.',
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const payload = {
        ...settings,
        ...(smtpPassInput.trim() ? { smtpPass: smtpPassInput.trim() } : {}),
        ...(saasMpAccessTokenInput.trim()
          ? { saasMpAccessToken: saasMpAccessTokenInput.trim() }
          : {}),
        ...(saasMpWebhookSecretInput.trim()
          ? { saasMpWebhookSecret: saasMpWebhookSecretInput.trim() }
          : {}),
      };
      const res = await fetch('/api/owner/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.status === 401) {
        setOwnerToken(null);
        throw new Error(data.error || 'Sesión de Owner expirada.');
      }
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar la configuración.');
      const saved = data.settings as SaasSettingsRecord;
      setSettings(saved);
      setSavedSnapshotJson(JSON.stringify(saved));
      setSmtpPassInput('');
      setSaasMpAccessTokenInput('');
      setSaasMpWebhookSecretInput('');
      setFeedbackMsg(
        `Parámetros globales guardados correctamente. Motor IA global: ${
          saved.aiMode === 'local'
            ? `LOCAL (${saved.localChatModel})`
            : `NUBE (${saved.onlineChatModel})`
        }.`,
      );
      onSaved?.(saved);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando parámetros.');
    } finally {
      setSaving(false);
    }
  };

  const updateField = <K extends keyof SaasSettingsRecord>(
    key: K,
    value: SaasSettingsRecord[K],
  ) => {
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const updateTenantField = <K extends keyof TenantAiDraft>(key: K, value: TenantAiDraft[K]) => {
    setTenantDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const activeLocalChatModel =
    configScope === 'tenant' && tenantDraft
      ? tenantDraft.localChatModel
      : settings?.localChatModel;
  const activeLocalEmbeddingModel =
    configScope === 'tenant' && tenantDraft
      ? tenantDraft.localEmbeddingModel
      : settings?.localEmbeddingModel;

  const allLocalOptions = Array.from(
    new Set([
      ...(activeLocalChatModel ? [activeLocalChatModel] : []),
      ...(activeLocalEmbeddingModel ? [activeLocalEmbeddingModel] : []),
      ...detectedOllamaModels,
      ...LOCAL_MODEL_SUGGESTIONS,
    ]),
  );

  const hasUnsavedGlobalChanges = Boolean(
    settings &&
      ((savedSnapshotJson && JSON.stringify(settings) !== savedSnapshotJson) ||
        smtpPassInput.trim() ||
        saasMpAccessTokenInput.trim() ||
        saasMpWebhookSecretInput.trim()),
  );
  const hasUnsavedTenantChanges = Boolean(
    tenantDraft && savedTenantDraftJson && JSON.stringify(tenantDraft) !== savedTenantDraftJson,
  );
  const hasUnsavedChanges =
    configScope === 'tenant' ? hasUnsavedTenantChanges : hasUnsavedGlobalChanges;

  const displayTenantName = tenantSnapshot?.tenantName || tenantName || `Local #${tenantId}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl">
        {/* TOP HEADER */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600/20 text-sky-300 border border-sky-500/30">
              <SlidersHorizontal className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-extrabold sm:text-base">
                {hasTenantContext && configScope === 'tenant'
                  ? `Config. SaaS · ${displayTenantName}`
                  : 'Configuración Maestra del SaaS'}
              </h2>
              <p className="truncate text-[11px] text-slate-300">
                {hasTenantContext && configScope === 'tenant'
                  ? 'Acceso exclusivo Owner · Cambios aislados solo para este restaurante'
                  : 'Acceso exclusivo Owner · Parámetros globales de la plataforma en vivo'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {ownerToken && !initialOwnerToken && (
              <button
                type="button"
                onClick={() => {
                  setOwnerToken(null);
                  setSettings(null);
                  setTenantSnapshot(null);
                  setTenantDraft(null);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition-colors hover:bg-slate-700"
              >
                <Lock className="h-3 w-3" />
                Bloquear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 transition-colors hover:bg-slate-700 hover:text-white"
              aria-label="Cerrar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* OWNER PASSWORD GATE */}
        {!ownerToken ? (
          <div className="overflow-y-auto p-6 sm:p-8">
            <div className="mx-auto max-w-md space-y-5">
              <div className="flex items-start gap-3 rounded-2xl border border-amber-200/90 bg-amber-50/90 p-4 text-xs text-amber-900">
                <ShieldAlert className="h-5 w-5 shrink-0 text-amber-700" />
                <div>
                  <p className="font-bold">Área restringida únicamente al Owner del SaaS</p>
                  <p className="mt-1 leading-relaxed">
                    Ingresá con el correo y contraseña de <strong>Owner Global</strong>. Las cuentas
                    de administrador de restaurante, mozo o cocina no tienen permisos para modificar
                    parámetros del sistema o modelos de IA.
                  </p>
                </div>
              </div>

              {authError && (
                <InlineErrorAlert message={authError} onClear={() => setAuthError(null)} />
              )}

              <form onSubmit={(e) => void handleOwnerLogin(e)} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Correo de Owner SaaS
                  </label>
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="owner@tudominio.com"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Contraseña de Owner
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </div>

                {authStatus && !authStatus.configured && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Confirmar Contraseña de Owner
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={authConfirmPassword}
                      onChange={(e) => setAuthConfirmPassword(e.target.value)}
                      placeholder="Repetí la contraseña"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                    />
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-700 px-5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
                  >
                    {authStatus && !authStatus.configured ? (
                      <ShieldCheck className="h-4 w-4" />
                    ) : (
                      <Lock className="h-4 w-4" />
                    )}
                    {authLoading
                      ? 'Verificando...'
                      : authStatus && !authStatus.configured
                        ? 'Crear Clave Owner y Acceder'
                        : 'Desbloquear Configuración'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : (
          /* AUTHENTICATED OWNER CONFIGURATION PANEL */
          <form onSubmit={(e) => void handleSaveSettings(e)} className="flex min-h-0 flex-1 flex-col">
            {/* SCOPE SWITCHER WHEN OPENED WITH A RESTAURANT CONTEXT */}
            {hasTenantContext && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/90 px-5 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfigScope('tenant');
                      setActiveTab('ai');
                      setErrorMsg(null);
                      setFeedbackMsg(null);
                      setTestResult(null);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                      configScope === 'tenant'
                        ? 'border-blue-700 bg-blue-700 text-white shadow-xs'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    Solo este restaurante: {displayTenantName}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setConfigScope('global');
                      setErrorMsg(null);
                      setFeedbackMsg(null);
                      setTestResult(null);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                      configScope === 'global'
                        ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Global SaaS (Todos los locales)
                  </button>
                </div>

                <span
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                    configScope === 'tenant'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  {configScope === 'tenant'
                    ? 'Aislado: solo afecta a este restaurante'
                    : 'Global: afecta a todos los locales sin config. propia'}
                </span>
              </div>
            )}

            {/* SUB-TABS (GLOBAL SAAS ONLY) */}
            {configScope === 'global' && (
              <div className="flex gap-4 overflow-x-auto no-scrollbar border-b border-slate-200 bg-slate-50/80 px-5">
                {(
                  [
                    { id: 'ai', label: 'Motor IA (Nube / Servidor Local)', icon: Bot },
                    { id: 'operations', label: 'Parámetros del SaaS', icon: SlidersHorizontal },
                    { id: 'channels', label: 'Canales, Correo & Cobros B2B', icon: Mail },
                    { id: 'security', label: 'Mantenimiento & Auditoría', icon: ShieldCheck },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 py-3 text-xs font-bold whitespace-nowrap transition-colors ${
                        activeTab === tab.id
                          ? 'border-blue-700 text-blue-800'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {errorMsg && <InlineErrorAlert message={errorMsg} onClear={() => setErrorMsg(null)} />}
              {feedbackMsg && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs font-medium text-emerald-800">
                  {feedbackMsg}
                </div>
              )}

              {testResult && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs text-blue-950 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-extrabold text-blue-800">
                      <CheckCircle2 className="h-4 w-4" />
                      Conexión IA Verificada ({testResult.mode.toUpperCase()})
                    </span>
                    <span className="font-mono text-[11px] text-blue-700">
                      {testResult.latencyMs} ms
                    </span>
                  </div>
                  <p>
                    Asistente: <code className="font-mono font-semibold">{testResult.chatModel}</code> ·
                    Búsqueda inteligente:{' '}
                    <code className="font-mono font-semibold">{testResult.embeddingModel}</code> (
                    {testResult.embeddingDimensions} dimensiones)
                  </p>
                  <p className="text-blue-800">
                    Respuesta de prueba: <em>"{testResult.chatReplyPreview}"</em>
                  </p>
                  {testResult.warning && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                      {testResult.warning}
                    </p>
                  )}
                </div>
              )}

              {loadingSettings || !settings || (configScope === 'tenant' && !tenantDraft) ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Cargando parámetros de configuración...
                </div>
              ) : configScope === 'tenant' && tenantDraft ? (
                /* PER-RESTAURANT ISOLATED AI CONFIGURATION */
                <div className="space-y-5">
                  <div className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50/80 p-4 text-xs text-blue-950">
                    <Building2 className="h-5 w-5 shrink-0 text-blue-700" />
                    <div>
                      <p className="font-extrabold">
                        Configuración de Motor IA exclusiva para &quot;{displayTenantName}&quot;
                      </p>
                      <p className="mt-0.5 text-blue-900/90 leading-relaxed">
                        Podés conectar este local a un servidor Ollama privado instalado en el
                        propio restaurante para no consumir tokens en la nube, sin afectar a los
                        demás locales de la plataforma.
                      </p>
                    </div>
                  </div>

                  {/* 3-WAY MODE CARDS */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={() => updateTenantField('mode', 'inherit')}
                      className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all ${
                        tenantDraft.mode === 'inherit'
                          ? 'border-blue-700 bg-sky-50/70 ring-1 ring-blue-700'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-700 text-white">
                        <Layers className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-extrabold text-slate-900">Heredar Global</p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          Usa el motor global actual (
                          <span className="font-semibold">
                            {!settings.aiEnabled
                              ? 'Deshabilitada'
                              : settings.aiMode === 'local'
                                ? `Local · ${settings.localChatModel}`
                                : `Nube · ${settings.onlineChatModel}`}
                          </span>
                          ).
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => updateTenantField('mode', 'local')}
                      className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all ${
                        tenantDraft.mode === 'local'
                          ? 'border-blue-700 bg-sky-50/70 ring-1 ring-blue-700'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
                        <Cpu className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-extrabold text-slate-900">
                          IA Local Dedicada
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          Servidor Ollama / OpenAI-compatible exclusivo para este restaurante. Cero
                          consumo de tokens de internet.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => updateTenantField('mode', 'online')}
                      className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all ${
                        tenantDraft.mode === 'online'
                          ? 'border-blue-700 bg-sky-50/70 ring-1 ring-blue-700'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
                        <Globe className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-extrabold text-slate-900">
                          IA Online Dedicada
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          Fuerza modelos en la nube para este restaurante aunque el global esté en
                          modo local.
                        </p>
                      </div>
                    </button>
                  </div>

                  {tenantDraft.mode !== 'inherit' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <div>
                        <p className="text-sm font-extrabold text-slate-900">
                          Habilitar Inteligencia Artificial en &quot;{displayTenantName}&quot;
                        </p>
                        <p className="text-xs text-slate-500">
                          Activa o pausa el Mozo IA QR, Consultor Admin e Importador solo en este
                          local.
                        </p>
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-800">
                        <input
                          type="checkbox"
                          checked={tenantDraft.aiEnabled}
                          onChange={(e) => updateTenantField('aiEnabled', e.target.checked)}
                          className="h-4 w-4 accent-blue-700"
                        />
                        {tenantDraft.aiEnabled ? 'IA Activa en este local' : 'IA Deshabilitada'}
                      </label>
                    </div>
                  )}

                  {tenantDraft.mode === 'local' && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                          <Server className="h-3.5 w-3.5 text-slate-700" />
                          Servidor IA Privado de {displayTenantName}
                        </h3>

                        <button
                          type="button"
                          onClick={() => void handleDetectOllamaModels(tenantDraft.localBaseUrl)}
                          disabled={detectingModels}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${detectingModels ? 'animate-spin' : ''}`}
                          />
                          {detectingModels
                            ? 'Buscando modelos...'
                            : 'Detectar Modelos Instalados'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Proveedor Local
                          </label>
                          <select
                            value={tenantDraft.localProvider}
                            onChange={(e) =>
                              updateTenantField(
                                'localProvider',
                                e.target.value as LocalAiProvider,
                              )
                            }
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                          >
                            <option value="ollama">Servidor IA Local Estándar (Ollama)</option>
                            <option value="openai_compatible">
                              Servidor Compatible Estándar (OpenAI / LM Studio)
                            </option>
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-slate-700">
                            URL Base del Servidor Local del Restaurante
                          </label>
                          <input
                            type="url"
                            required
                            value={tenantDraft.localBaseUrl}
                            onChange={(e) => updateTenantField('localBaseUrl', e.target.value)}
                            placeholder="http://192.168.1.50:11434"
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Modelo de Chat Local
                          </label>
                          <input
                            type="text"
                            list="local-models-list"
                            value={tenantDraft.localChatModel}
                            onChange={(e) => updateTenantField('localChatModel', e.target.value)}
                            placeholder="qwen3.5:9b"
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Modelo de Indexación Local
                          </label>
                          <input
                            type="text"
                            list="local-models-list"
                            value={tenantDraft.localEmbeddingModel}
                            onChange={(e) =>
                              updateTenantField('localEmbeddingModel', e.target.value)
                            }
                            placeholder="lexical-rag-384 o nomic-embed-text"
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateTenantField('localEmbeddingModel', 'lexical-rag-384')
                            }
                            className="mt-1 text-[11px] font-semibold text-blue-700 hover:underline"
                          >
                            Usar búsqueda rápida integrada
                          </button>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Timeout de Respuesta (ms)
                          </label>
                          <input
                            type="number"
                            min={5000}
                            max={600000}
                            step={5000}
                            value={tenantDraft.localRequestTimeoutMs}
                            onChange={(e) =>
                              updateTenantField('localRequestTimeoutMs', Number(e.target.value))
                            }
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                          />
                        </div>
                      </div>

                      <datalist id="local-models-list">
                        {allLocalOptions.map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>

                      <div className="space-y-1.5">
                        <p className="text-[11px] font-semibold text-slate-500">
                          {detectedOllamaModels.length > 0
                            ? 'Modelos instalados detectados (clic para asignar al chat):'
                            : 'Modelos sugeridos (clic para usar):'}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {(detectedOllamaModels.length > 0
                            ? detectedOllamaModels
                            : ['qwen3.5:9b', 'nomic-embed-text', 'llama3.2', 'bge-m3']
                          ).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                updateTenantField('localChatModel', m);
                                if (
                                  m.includes('embed') ||
                                  m.includes('bge') ||
                                  tenantDraft.localEmbeddingModel === tenantDraft.localChatModel
                                ) {
                                  updateTenantField('localEmbeddingModel', m);
                                }
                              }}
                              className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                                tenantDraft.localChatModel === m
                                  ? 'border-blue-700 bg-blue-700 text-white'
                                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-600'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {tenantDraft.mode === 'online' && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                          Parámetros en la Nube para {displayTenantName}
                        </h3>
                        <span className="rounded-md bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-800">
                          Nube Dedicada
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Modelo Principal
                          </label>
                          <input
                            type="text"
                            list="online-chat-presets"
                            value={tenantDraft.onlineChatModel}
                            onChange={(e) => updateTenantField('onlineChatModel', e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                          />
                          <datalist id="online-chat-presets">
                            {ONLINE_CHAT_PRESETS.map((m) => (
                              <option key={m} value={m} />
                            ))}
                          </datalist>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Modelo de Respaldo
                          </label>
                          <input
                            type="text"
                            list="online-chat-presets"
                            value={tenantDraft.onlineFallbackModel}
                            onChange={(e) =>
                              updateTenantField('onlineFallbackModel', e.target.value)
                            }
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Modelo de Indexación
                          </label>
                          <input
                            type="text"
                            list="online-embed-presets"
                            value={tenantDraft.onlineEmbeddingModel}
                            onChange={(e) =>
                              updateTenantField('onlineEmbeddingModel', e.target.value)
                            }
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                          />
                          <datalist id="online-embed-presets">
                            {ONLINE_EMBEDDING_PRESETS.map((m) => (
                              <option key={m} value={m} />
                            ))}
                          </datalist>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                    <p className="text-xs text-slate-600">
                      Podés verificar la conectividad del motor seleccionado antes de guardar.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        void handleTestAiConnection(
                          tenantDraft.mode === 'inherit'
                            ? undefined
                            : {
                                aiEnabled: tenantDraft.aiEnabled,
                                aiMode: tenantDraft.mode,
                                onlineChatModel: tenantDraft.onlineChatModel,
                                onlineFallbackModel: tenantDraft.onlineFallbackModel,
                                onlineEmbeddingModel: tenantDraft.onlineEmbeddingModel,
                                localProvider: tenantDraft.localProvider,
                                localBaseUrl: tenantDraft.localBaseUrl,
                                localChatModel: tenantDraft.localChatModel,
                                localEmbeddingModel: tenantDraft.localEmbeddingModel,
                                localRequestTimeoutMs: tenantDraft.localRequestTimeoutMs,
                              },
                        )
                      }
                      disabled={testingAi}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-700 bg-white px-4 text-xs font-bold text-blue-800 hover:bg-sky-50 disabled:opacity-50"
                    >
                      <Activity className={`h-3.5 w-3.5 ${testingAi ? 'animate-pulse' : ''}`} />
                      {testingAi
                        ? 'Probando conexión IA...'
                        : tenantDraft.mode === 'inherit'
                          ? 'Probar Conexión Global Heredada'
                          : `Probar Conexión (${tenantDraft.mode === 'local' ? 'Local' : 'Nube'})`}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* TAB 1: GLOBAL AI CONFIGURATION (ONLINE VS LOCAL OLLAMA) */}
                  {activeTab === 'ai' && (
                    <div className="space-y-5">
                      {hasTenantContext && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs font-medium text-amber-950">
                          <strong>Modo Global SaaS:</strong> cualquier cambio aquí aplica a{' '}
                          <strong>todos los restaurantes</strong> que no tengan una configuración IA
                          propia. Para cambiar solo a &quot;{displayTenantName}&quot;, volvé a la
                          pestaña &quot;Solo este restaurante&quot; arriba.
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                        <div>
                          <p className="text-sm font-extrabold text-slate-900">
                            Habilitar Inteligencia Artificial en el SaaS
                          </p>
                          <p className="text-xs text-slate-500">
                            Controla el Asistente de Mesa QR y el Consultor IA del Panel Admin.
                          </p>
                        </div>
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-800">
                          <input
                            type="checkbox"
                            checked={settings.aiEnabled}
                            onChange={(e) => updateField('aiEnabled', e.target.checked)}
                            className="h-4 w-4 accent-blue-700"
                          />
                          {settings.aiEnabled ? 'IA Activa' : 'IA Deshabilitada'}
                        </label>
                      </div>

                      {/* MODE SELECTOR */}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => updateField('aiMode', 'online' as AiMode)}
                          className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all ${
                            settings.aiMode === 'online'
                              ? 'border-blue-700 bg-sky-50/70 ring-1 ring-blue-700'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
                            <Globe className="h-4 w-4" />
                          </div>
                          <div>
                            <p className="text-sm font-extrabold text-slate-900">
                              Modo Online (Nube)
                            </p>
                            <p className="mt-0.5 text-xs text-slate-600">
                              Conecta con el motor en la nube configurado ({settings.onlineChatModel}) y{' '}
                              {settings.onlineEmbeddingModel} para análisis inteligente.
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => updateField('aiMode', 'local' as AiMode)}
                          className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all ${
                            settings.aiMode === 'local'
                              ? 'border-blue-700 bg-sky-50/70 ring-1 ring-blue-700'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
                            <Cpu className="h-4 w-4" />
                          </div>
                          <div>
                            <p className="text-sm font-extrabold text-slate-900">
                              Modo Local (Servidor Privado)
                            </p>
                            <p className="mt-0.5 text-xs text-slate-600">
                              Conecta con tu servidor IA privado (ej.{' '}
                              <code className="font-mono font-semibold">qwen3.5:9b</code>) sin
                              consumo externo.
                            </p>
                          </div>
                        </button>
                      </div>

                      {/* ONLINE CONFIG */}
                      {settings.aiMode === 'online' && (
                        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                              Parámetros de Conexión en la Nube
                            </h3>
                            <span className="rounded-md bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-800">
                              Nube
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                Modelo Principal de Asistente / Análisis
                              </label>
                              <input
                                type="text"
                                list="online-chat-presets"
                                value={settings.onlineChatModel}
                                onChange={(e) => updateField('onlineChatModel', e.target.value)}
                                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                              />
                              <datalist id="online-chat-presets">
                                {ONLINE_CHAT_PRESETS.map((m) => (
                                  <option key={m} value={m} />
                                ))}
                              </datalist>
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                Modelo de Respaldo (Alta Demanda)
                              </label>
                              <input
                                type="text"
                                list="online-chat-presets"
                                value={settings.onlineFallbackModel}
                                onChange={(e) => updateField('onlineFallbackModel', e.target.value)}
                                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                              />
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                Modelo de Indexación Inteligente
                              </label>
                              <input
                                type="text"
                                list="online-embed-presets"
                                value={settings.onlineEmbeddingModel}
                                onChange={(e) => updateField('onlineEmbeddingModel', e.target.value)}
                                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                              />
                              <datalist id="online-embed-presets">
                                {ONLINE_EMBEDDING_PRESETS.map((m) => (
                                  <option key={m} value={m} />
                                ))}
                              </datalist>
                            </div>
                          </div>

                          <p className="text-[11px] text-slate-500">
                            La credencial del proveedor en la nube se administra de forma segura desde
                            la configuración protegida del servidor.
                          </p>
                        </div>
                      )}

                      {/* LOCAL CONFIG */}
                      {settings.aiMode === 'local' && (
                        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                              <Server className="h-3.5 w-3.5 text-slate-700" />
                              Conexión con Servidor IA Privado
                            </h3>

                            <button
                              type="button"
                              onClick={() => void handleDetectOllamaModels()}
                              disabled={detectingModels}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${detectingModels ? 'animate-spin' : ''}`}
                              />
                              {detectingModels
                                ? 'Buscando modelos...'
                                : 'Detectar Modelos Instalados'}
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                Proveedor Local
                              </label>
                              <select
                                value={settings.localProvider}
                                onChange={(e) =>
                                  updateField('localProvider', e.target.value as LocalAiProvider)
                                }
                                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                              >
                                <option value="ollama">Servidor IA Local Estándar</option>
                                <option value="openai_compatible">
                                  Servidor Compatible Estándar
                                </option>
                              </select>
                            </div>

                            <div className="sm:col-span-2">
                              <label className="block text-xs font-semibold text-slate-700">
                                URL Base del Servidor Local
                              </label>
                              <input
                                type="url"
                                required
                                value={settings.localBaseUrl}
                                onChange={(e) => updateField('localBaseUrl', e.target.value)}
                                placeholder="http://127.0.0.1:11434"
                                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                Modelo de Chat Local
                              </label>
                              <input
                                type="text"
                                list="local-models-list"
                                value={settings.localChatModel}
                                onChange={(e) => updateField('localChatModel', e.target.value)}
                                placeholder="qwen3.5:9b"
                                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                              />
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                Modelo de Indexación Local
                              </label>
                              <input
                                type="text"
                                list="local-models-list"
                                value={settings.localEmbeddingModel}
                                onChange={(e) => updateField('localEmbeddingModel', e.target.value)}
                                placeholder="Modo rápido integrado o modelo local"
                                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                              />
                              <button
                                type="button"
                                onClick={() => updateField('localEmbeddingModel', 'lexical-rag-384')}
                                className="mt-1 text-[11px] font-semibold text-blue-700 hover:underline"
                              >
                                Usar búsqueda rápida integrada
                              </button>
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700">
                                Timeout de Respuesta (ms)
                              </label>
                              <input
                                type="number"
                                min={5000}
                                max={600000}
                                step={5000}
                                value={settings.localRequestTimeoutMs}
                                onChange={(e) =>
                                  updateField('localRequestTimeoutMs', Number(e.target.value))
                                }
                                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                              />
                              <p className="mt-1 text-[10px] text-slate-500">
                                Sugerido 180000 ms (3 min) para modelos 9B locales.
                              </p>
                            </div>
                          </div>

                          <datalist id="local-models-list">
                            {allLocalOptions.map((m) => (
                              <option key={m} value={m} />
                            ))}
                          </datalist>

                          {/* Quick selectable detected/recommended model chips */}
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold text-slate-500">
                              {detectedOllamaModels.length > 0
                                ? 'Modelos instalados detectados (clic para asignar como modelo de chat):'
                                : 'Modelos rápidos sugeridos (clic para usar):'}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {(detectedOllamaModels.length > 0
                                ? detectedOllamaModels
                                : ['qwen3.5:9b', 'nomic-embed-text', 'llama3.2', 'bge-m3']
                              ).map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => {
                                    updateField('localChatModel', m);
                                    if (
                                      m.includes('embed') ||
                                      m.includes('bge') ||
                                      settings.localEmbeddingModel === settings.localChatModel
                                    ) {
                                      updateField('localEmbeddingModel', m);
                                    }
                                  }}
                                  className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                                    settings.localChatModel === m
                                      ? 'border-blue-700 bg-blue-700 text-white'
                                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-600'
                                  }`}
                                >
                                  {m}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* CONTEXT TUNING + LIVE CONNECTION TEST */}
                      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                        <div className="grid grid-cols-2 gap-3">
                          <label className="block text-xs font-semibold text-slate-700">
                            Bloques de Contexto Carta QR
                            <input
                              type="number"
                              min={2}
                              max={20}
                              value={settings.ragTopKQr}
                              onChange={(e) => updateField('ragTopKQr', Number(e.target.value))}
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                            />
                          </label>
                          <label className="block text-xs font-semibold text-slate-700">
                            Bloques de Contexto Admin
                            <input
                              type="number"
                              min={2}
                              max={20}
                              value={settings.ragTopKAdmin}
                              onChange={(e) => updateField('ragTopKAdmin', Number(e.target.value))}
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                            />
                          </label>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleTestAiConnection()}
                          disabled={testingAi}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-700 bg-white px-4 text-xs font-bold text-blue-800 hover:bg-sky-50 disabled:opacity-50"
                        >
                          <Activity className={`h-3.5 w-3.5 ${testingAi ? 'animate-pulse' : ''}`} />
                          {testingAi
                            ? 'Probando conexión e indexación...'
                            : 'Probar Conexión IA Activa'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: GLOBAL SAAS OPERATIONAL PARAMETERS */}
                  {activeTab === 'operations' && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Nombre de Marca SaaS
                        <input
                          type="text"
                          required
                          value={settings.brandName}
                          onChange={(e) => updateField('brandName', e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Email de Soporte SaaS
                        <input
                          type="email"
                          value={settings.supportEmail}
                          onChange={(e) => updateField('supportEmail', e.target.value)}
                          placeholder="soporte@siberica.app"
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Moneda por Defecto
                        <input
                          type="text"
                          value={settings.defaultCurrency}
                          onChange={(e) => updateField('defaultCurrency', e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Alícuota IVA por Defecto (%)
                        <input
                          type="number"
                          min={0}
                          max={35}
                          value={settings.defaultVatRate}
                          onChange={(e) => updateField('defaultVatRate', Number(e.target.value))}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Tiempo de Preparación Base (min)
                        <input
                          type="number"
                          min={1}
                          max={180}
                          value={settings.defaultPrepMinutes}
                          onChange={(e) => updateField('defaultPrepMinutes', Number(e.target.value))}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Duración de Sesión QR en Mesa (horas)
                        <input
                          type="number"
                          min={1}
                          max={48}
                          value={settings.qrSessionTtlHours}
                          onChange={(e) => updateField('qrSessionTtlHours', Number(e.target.value))}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Ventana de Bloqueo por Reserva (min)
                        <input
                          type="number"
                          min={15}
                          max={360}
                          value={settings.reservationBlockMinutes}
                          onChange={(e) =>
                            updateField('reservationBlockMinutes', Number(e.target.value))
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Máximo de Ítems por Pedido QR
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={settings.maxOrderItemsPerSubmit}
                          onChange={(e) =>
                            updateField('maxOrderItemsPerSubmit', Number(e.target.value))
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                        />
                      </label>

                      <div className="sm:col-span-2 rounded-2xl border border-sky-200 bg-sky-50/40 p-4 space-y-3">
                        <div>
                          <p className="text-xs font-extrabold uppercase tracking-wide text-blue-900">
                            Versión del Sistema
                          </p>
                          <p className="text-[11px] text-slate-600">
                            Al incrementar este número, cada restaurante con una versión anterior se actualizará automáticamente en silencio al estar Online.
                          </p>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <label className="block text-xs font-semibold text-slate-700">
                            Número de Versión
                            <input
                              type="text"
                              value={settings.systemVersion || '1.0.0'}
                              onChange={(e) => updateField('systemVersion', e.target.value)}
                              placeholder="1.0.0"
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                            />
                          </label>
                          <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                            Novedades de la Versión (opcional)
                            <input
                              type="text"
                              value={settings.systemVersionNotes || ''}
                              onChange={(e) => updateField('systemVersionNotes', e.target.value)}
                              placeholder="Mejoras en caja, salón y sincronización"
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 2B: CHANNELS (SMTP, WHATSAPP GLOBAL, SAAS MERCADO PAGO B2B & LOGS) */}
                  {activeTab === 'channels' && (
                    <div className="space-y-5">
                      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                            <Mail className="h-3.5 w-3.5 text-blue-700" />
                            Servidor de Correo Saliente (Códigos, Claves &amp; Recibos B2B)
                          </h3>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                            {settings.hasSmtpPassword ? 'Correo Configurado' : 'Modo Prueba Local'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
                          <span className="font-bold text-slate-600 mr-1">
                            Presets rápidos:
                          </span>
                          {[
                            {
                              label: 'Resend (Recomendado)',
                              host: 'smtp.resend.com',
                              port: 587,
                              secure: false,
                              user: 'resend',
                            },
                            {
                              label: 'Brevo',
                              host: 'smtp-relay.brevo.com',
                              port: 587,
                              secure: false,
                              user: '',
                            },
                            {
                              label: 'Zoho Mail (Conexión segura)',
                              host: 'smtp.zoho.com',
                              port: 465,
                              secure: true,
                              user: '',
                            },
                            {
                              label: 'Gmail App Password',
                              host: 'smtp.gmail.com',
                              port: 465,
                              secure: true,
                              user: '',
                            },
                          ].map((p) => (
                            <button
                              key={p.label}
                              type="button"
                              onClick={() => {
                                updateField('smtpHost', p.host);
                                updateField('smtpPort', p.port);
                                updateField('smtpSecure', p.secure);
                                if (p.user) updateField('smtpUser', p.user);
                              }}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-sky-50 hover:border-blue-600 hover:text-blue-900"
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <label className="block text-xs font-semibold text-slate-700">
                            Servidor de Correo (Host)
                            <input
                              type="text"
                              value={settings.smtpHost || ''}
                              onChange={(e) => updateField('smtpHost', e.target.value)}
                              placeholder="smtp.resend.com"
                              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                            />
                          </label>
                          <label className="block text-xs font-semibold text-slate-700">
                            Puerto de Salida
                            <input
                              type="number"
                              value={settings.smtpPort ?? 587}
                              onChange={(e) => {
                                const port = Number(e.target.value);
                                updateField('smtpPort', port);
                                if (port === 465) updateField('smtpSecure', true);
                                else if (port === 587) updateField('smtpSecure', false);
                              }}
                              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                            />
                          </label>
                          <label className="block text-xs font-semibold text-slate-700">
                            Remitente (`From`)
                            <input
                              type="text"
                              value={settings.smtpFromEmail || ''}
                              onChange={(e) => updateField('smtpFromEmail', e.target.value)}
                              placeholder="SIBERICA <hola@tudominio.com>"
                              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                            />
                          </label>
                          <label className="block text-xs font-semibold text-slate-700">
                            Usuario de Correo
                            <input
                              type="text"
                              value={settings.smtpUser || ''}
                              onChange={(e) => updateField('smtpUser', e.target.value)}
                              placeholder="resend o tu@correo.com"
                              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                            />
                          </label>
                          <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                            Contraseña o Clave de Envío (dejar vacío para conservar)
                            <input
                              type="password"
                              value={smtpPassInput}
                              onChange={(e) => setSmtpPassInput(e.target.value)}
                              placeholder={settings.hasSmtpPassword ? '•••••••• (guardada)' : 're_...'}
                              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                            />
                          </label>
                          <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                            Responder a (`Reply-To` — casilla donde recibís respuestas de clientes)
                            <input
                              type="email"
                              value={settings.smtpReplyTo || ''}
                              onChange={(e) => updateField('smtpReplyTo', e.target.value)}
                              placeholder="soporte@tudominio.com o tucuenta@gmail.com"
                              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                            />
                          </label>
                          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 self-end">
                            <input
                              type="checkbox"
                              checked={Boolean(settings.smtpSecure)}
                              onChange={(e) => updateField('smtpSecure', e.target.checked)}
                            />
                            Conexión cifrada directa (Puerto 465)
                          </label>
                        </div>

                        {String(settings.smtpHost || '').toLowerCase().includes('gmail.com') && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                            <strong>Importante para Gmail:</strong> Google rechaza tu contraseña
                            normal (<code className="font-mono">535-5.7.8</code>). Activá{' '}
                            <strong>Verificación en 2 pasos</strong> en{' '}
                            <code className="font-mono">siberica.oficial@gmail.com</code> y pegá aquí
                            una <strong>Contraseña de aplicación de 16 caracteres</strong> (creada
                            en <code className="font-mono">myaccount.google.com/apppasswords</code>
                            ). SIBERICA limpia los espacios automáticamente. Recordá también hacer
                            clic en <strong>Guardar Configuración</strong> después de probar.
                          </div>
                        )}

                        <p className="text-[11px] text-slate-500">
                          Tip: Resend y Brevo envían correos salientes con alta entregabilidad
                          (si usás Resend con clave <code className="font-mono">re_...</code>, SIBERICA
                          envía por canal web seguro incluso si el proveedor bloquea puertos de correo).
                          Para recibir respuestas en tu propio dominio (ej:{' '}
                          <code className="font-mono">hola@tudominio.com</code>), configurá el
                          enrutamiento en <strong>Zoho Mail</strong> o{' '}
                          <strong>Cloudflare Email Routing</strong> (gratis hacia tu Gmail) y
                          colocá esa dirección en <strong>Responder a</strong>.
                        </p>

                        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                          <input
                            type="email"
                            value={smtpTestEmail}
                            onChange={(e) => setSmtpTestEmail(e.target.value)}
                            placeholder="Email destinatario prueba (ej: vos@gmail.com)"
                            className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={testingSmtp}
                            onClick={() => void handleTestSmtp()}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-blue-700 bg-white px-3 text-xs font-bold text-blue-800 hover:bg-sky-50 disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" />
                            {testingSmtp ? 'Enviando...' : 'Probar Envío de Correo'}
                          </button>
                        </div>
                      </div>

                      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                            <CreditCard className="h-3.5 w-3.5 text-blue-700" />
                            Cobro B2B Real SaaS (Mercado Pago)
                          </h3>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                            {settings.hasSaasMpAccessToken ? 'Mercado Pago Activo' : 'Modo Prueba'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          URL de notificaciones B2B para pegar en Mercado Pago:{' '}
                          <code className="font-mono font-semibold text-slate-800">
                            {window.location.origin}/api/webhooks/saas/mercadopago
                          </code>
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <label className="block text-xs font-semibold text-slate-700">
                            Token de Acceso Mercado Pago SaaS (dejar vacío para conservar)
                            <input
                              type="password"
                              value={saasMpAccessTokenInput}
                              onChange={(e) => setSaasMpAccessTokenInput(e.target.value)}
                              placeholder={
                                settings.hasSaasMpAccessToken ? '•••••••• (guardado)' : 'APP_USR-...'
                              }
                              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                            />
                          </label>
                          <label className="block text-xs font-semibold text-slate-700">
                            Clave Secreta de Notificaciones Mercado Pago
                            <input
                              type="password"
                              value={saasMpWebhookSecretInput}
                              onChange={(e) => setSaasMpWebhookSecretInput(e.target.value)}
                              placeholder={
                                settings.hasSaasMpWebhookSecret ? '•••••••• (guardado)' : 'whsec_...'
                              }
                              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                            />
                          </label>
                        </div>

                        <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-semibold text-slate-800">
                          <span>
                            Activar renovación automática diaria y expiración de trials en
                            background
                          </span>
                          <input
                            type="checkbox"
                            checked={settings.autoBillingEnabled !== false}
                            onChange={(e) => updateField('autoBillingEnabled', e.target.checked)}
                            className="h-4 w-4 accent-blue-700"
                          />
                        </label>
                      </div>

                      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                        <h4 className="text-xs font-extrabold text-slate-900">
                          Últimos envíos registrados en la plataforma ({messagingLogs.length})
                        </h4>
                        {messagingLogs.length === 0 ? (
                          <p className="text-xs text-slate-500">Sin envíos registrados todavía.</p>
                        ) : (
                          <div className="max-h-52 space-y-1.5 overflow-y-auto text-[11px]">
                            {messagingLogs.slice(0, 20).map((m) => (
                              <div
                                key={m.id}
                                className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2 space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-slate-800">
                                    <strong>{m.channel}</strong> &rarr; {m.recipient} ({m.eventType})
                                  </span>
                                  <span
                                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono font-semibold ${
                                      m.status === 'sent'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : m.status === 'failed'
                                          ? 'bg-rose-50 text-rose-700'
                                          : 'bg-amber-50 text-amber-800'
                                    }`}
                                  >
                                    {m.status}
                                  </span>
                                </div>
                                {m.errorMessage && (
                                  <p className="break-words font-mono text-[10px] leading-snug text-rose-700">
                                    {m.errorMessage}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 3: MAINTENANCE & AUDIT */}
                  {activeTab === 'security' && (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                        <label className="flex items-center justify-between gap-3 cursor-pointer">
                          <div>
                            <p className="text-sm font-bold text-slate-900">
                              Modo Mantenimiento Público (Carta QR)
                            </p>
                            <p className="text-xs text-slate-500">
                              Pausa nuevas sesiones QR mientras Admin y Owner siguen operando.
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={settings.maintenanceMode}
                            onChange={(e) => updateField('maintenanceMode', e.target.checked)}
                            className="h-4 w-4 accent-amber-600"
                          />
                        </label>

                        <label className="block text-xs font-semibold text-slate-700">
                          Mensaje de Mantenimiento
                          <input
                            type="text"
                            value={settings.maintenanceMessage}
                            onChange={(e) => updateField('maintenanceMessage', e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="rounded-xl border border-slate-200 bg-white p-4">
                          <label className="flex items-center justify-between gap-2 cursor-pointer">
                            <div>
                              <p className="text-xs font-bold text-slate-900">
                                Captura Automática de Errores en Pantalla
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                Habilita el botón &quot;Reportar error&quot; ante fallos inesperados.
                              </p>
                            </div>
                            <input
                              type="checkbox"
                              checked={settings.errorCaptureConsoleEnabled}
                              onChange={(e) =>
                                updateField('errorCaptureConsoleEnabled', e.target.checked)
                              }
                              className="h-4 w-4 accent-blue-700"
                            />
                          </label>
                        </div>

                        <label className="block rounded-xl border border-slate-200 bg-white p-4 text-xs font-semibold text-slate-700">
                          Retención de Auditoría &amp; Fallos (días)
                          <input
                            type="number"
                            min={7}
                            max={3650}
                            value={settings.auditRetentionDays}
                            onChange={(e) =>
                              updateField('auditRetentionDays', Number(e.target.value))
                            }
                            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                        <div className="max-w-md">
                          <p className="text-xs font-bold text-slate-900">
                            Tareas Automáticas Diarias (Renovaciones + Depuración de Registros)
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Último ciclo de cobro:{' '}
                            {settings.lastBillingRunAt
                              ? new Date(settings.lastBillingRunAt).toLocaleString('es-AR')
                              : 'Pendiente'}{' '}
                            · Última depuración:{' '}
                            {settings.lastPurgeRunAt
                              ? new Date(settings.lastPurgeRunAt).toLocaleString('es-AR')
                              : 'Pendiente'}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleRunSchedulerNow()}
                            disabled={runningScheduler}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-700 bg-white px-4 text-xs font-semibold text-blue-800 hover:bg-sky-50 disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${runningScheduler ? 'animate-spin' : ''}`}
                            />
                            {runningScheduler ? 'Ejecutando...' : 'Ejecutar Ciclo Ahora'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePurgeLogs()}
                            disabled={purgingLogs}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-700" />
                            {purgingLogs ? 'Depurando...' : 'Ejecutar depuración de registros'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* FOOTER */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="flex flex-col gap-0.5">
                {hasUnsavedChanges && (
                  <span className="text-[11px] font-bold text-amber-700">
                    {configScope === 'tenant'
                      ? `Tenés cambios sin guardar para "${displayTenantName}".`
                      : 'Tenés cambios globales sin guardar — tocá "Guardar Configuración Global" para aplicarlos.'}
                  </span>
                )}
                <span className="font-mono text-[11px] text-slate-500">
                  {configScope === 'tenant'
                    ? tenantSnapshot?.override?.updatedAt
                      ? `Último cambio local: ${tenantSnapshot.override.updatedByEmail || 'owner'} · ${new Date(tenantSnapshot.override.updatedAt).toLocaleString('es-AR')}`
                      : 'Actualmente heredando configuración global del SaaS'
                    : settings
                      ? `Último cambio global: ${settings.updatedByEmail} · ${new Date(settings.updatedAt).toLocaleString('es-AR')}`
                      : ''}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={saving || !settings || (configScope === 'tenant' && !tenantDraft)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving
                    ? 'Guardando...'
                    : configScope === 'tenant'
                      ? `Guardar Config. SaaS · ${displayTenantName}`
                      : 'Guardar Configuración Global'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
