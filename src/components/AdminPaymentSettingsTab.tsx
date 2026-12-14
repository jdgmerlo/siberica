import {
  CheckCircle2,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  Lock,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { formatARS, type QrPaymentIntentRecord, type Tenant } from '../types.ts';

interface AdminPaymentSettingsTabProps {
  tenantId: number;
  tenant: Tenant | null;
  authToken: string;
  qrSelfCheckoutEnabled?: boolean;
  qrPaymentIntents?: QrPaymentIntentRecord[];
  onRefresh?: () => Promise<void>;
  onUpdated: (updatedTenant: Tenant) => void;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

function isSafeHttpsUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    return new URL(trimmed).protocol === 'https:';
  } catch {
    return false;
  }
}

export function AdminPaymentSettingsTab({
  tenantId,
  tenant,
  authToken,
  qrSelfCheckoutEnabled = true,
  qrPaymentIntents = [],
  onRefresh,
  onUpdated,
  onFeedback,
  onError,
}: AdminPaymentSettingsTabProps) {
  const [mercadoPagoEnabled, setMercadoPagoEnabled] = useState(
    Boolean(tenant?.mercadoPagoEnabled),
  );
  const [mercadoPagoAccount, setMercadoPagoAccount] = useState(
    tenant?.mercadoPagoAccount || '',
  );
  const [mercadoPagoLink, setMercadoPagoLink] = useState(tenant?.mercadoPagoLink || '');
  const [mpAccessToken, setMpAccessToken] = useState('');
  const [mpWebhookSecret, setMpWebhookSecret] = useState('');
  const [clearMpApiCreds, setClearMpApiCreds] = useState(false);

  const [transferAlias, setTransferAlias] = useState(tenant?.transferAlias || '');
  const [transferCbu, setTransferCbu] = useState(tenant?.transferCbu || '');
  const [transferBankName, setTransferBankName] = useState(tenant?.transferBankName || '');
  const [saving, setSaving] = useState(false);
  const [confirmingIntentId, setConfirmingIntentId] = useState<number | null>(null);

  useEffect(() => {
    if (!tenant) return;
    setMercadoPagoEnabled(Boolean(tenant.mercadoPagoEnabled));
    setMercadoPagoAccount(tenant.mercadoPagoAccount || '');
    setMercadoPagoLink(tenant.mercadoPagoLink || '');
    setTransferAlias(tenant.transferAlias || '');
    setTransferCbu(tenant.transferCbu || '');
    setTransferBankName(tenant.transferBankName || '');
  }, [tenant]);

  const previewHasMp =
    mercadoPagoEnabled &&
    Boolean(
      mercadoPagoAccount.trim() ||
        mercadoPagoLink.trim() ||
        tenant?.hasMercadoPagoApiToken ||
        mpAccessToken.trim(),
    );
  const previewHasTransfer = Boolean(transferAlias.trim() || transferCbu.trim());
  const linkLooksValid =
    !mercadoPagoLink.trim() || isSafeHttpsUrl(mercadoPagoLink.trim());
  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/mercadopago/${tenantId}`
      : `/api/webhooks/mercadopago/${tenantId}`;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onError('');
    onFeedback('');

    if (mercadoPagoLink.trim() && !isSafeHttpsUrl(mercadoPagoLink.trim())) {
      onError('El link de pago de Mercado Pago debe ser una URL válida que empiece con https://.');
      return;
    }

    const willHaveApiToken =
      Boolean(mpAccessToken.trim()) ||
      (Boolean(tenant?.hasMercadoPagoApiToken) && !clearMpApiCreds);

    if (
      mercadoPagoEnabled &&
      !mercadoPagoAccount.trim() &&
      !mercadoPagoLink.trim() &&
      !willHaveApiToken
    ) {
      onError(
        'Para activar Mercado Pago en la carta QR, ingresá tu Alias/CVU, tu link https:// o tu clave de conexión de Mercado Pago.',
      );
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/payment-settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          tenantId,
          mercadoPagoEnabled,
          mercadoPagoAccount: mercadoPagoAccount.trim(),
          mercadoPagoLink: mercadoPagoLink.trim(),
          mercadoPagoAccessToken: mpAccessToken.trim() || undefined,
          mercadoPagoWebhookSecret: mpWebhookSecret.trim() || undefined,
          clearMercadoPagoApiCredentials: clearMpApiCreds,
          transferAlias: transferAlias.trim(),
          transferCbu: transferCbu.trim(),
          transferBankName: transferBankName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudieron guardar los medios de pago.');
      }
      setMpAccessToken('');
      setMpWebhookSecret('');
      setClearMpApiCreds(false);
      onUpdated(data.tenant as Tenant);
      onFeedback(
        mercadoPagoEnabled
          ? 'Medios de pago guardados. Checkout QR y alias actualizados.'
          : 'Medios de pago guardados. Mercado Pago permanece oculto en la carta QR.',
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando medios de pago.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmQrPayment = async (intentId: number) => {
    setConfirmingIntentId(intentId);
    onError('');
    try {
      const res = await fetch(`/api/staff/qr-payments/${intentId}/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo confirmar el cobro QR.');
      onFeedback(`Cobro QR #${intentId} acreditado en caja y pedido marcado como pagado.`);
      if (onRefresh) await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error confirmando cobro QR.');
    } finally {
      setConfirmingIntentId(null);
    }
  };

  const pendingIntents = qrPaymentIntents.filter((p) => p.status === 'pending');

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="lg:col-span-7 space-y-5"
      >
        {/* MERCADO PAGO CONFIG */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-200/70 bg-sky-50 text-sky-700">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                  Cobro con Mercado Pago &amp; Checkout QR Automático
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  Configurá tu alias público o conectá tu cuenta de Mercado Pago para generar
                  cobros digitales en la mesa y conciliar acreditaciones automáticamente.
                </p>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-100/70">
              <input
                type="checkbox"
                checked={mercadoPagoEnabled}
                onChange={(e) => setMercadoPagoEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-blue-700 text-blue-700 focus:ring-blue-700"
              />
              <span>{mercadoPagoEnabled ? 'Habilitado en QR' : 'Deshabilitado'}</span>
            </label>
          </div>

          <div
            className={`grid grid-cols-1 gap-3.5 sm:grid-cols-2 transition-opacity ${
              mercadoPagoEnabled ? 'opacity-100' : 'opacity-60'
            }`}
          >
            <label className="block text-xs font-semibold text-slate-700">
              Cuenta / Alias / CVU de Mercado Pago
              <input
                type="text"
                value={mercadoPagoAccount}
                onChange={(e) => setMercadoPagoAccount(e.target.value)}
                placeholder="Ej: mi.restaurante.mp"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-xs text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              Link de Pago o QR Mercado Pago (opcional)
              <input
                type="url"
                value={mercadoPagoLink}
                onChange={(e) => setMercadoPagoLink(e.target.value)}
                placeholder="https://link.mercadopago.com.ar/..."
                className={`mt-1.5 w-full rounded-xl border px-3 py-2 font-mono text-xs text-slate-900 transition-colors focus:outline-none ${
                  linkLooksValid
                    ? 'border-slate-200 bg-slate-50/50 focus:border-blue-700 focus:bg-white'
                    : 'border-red-400 bg-red-50 focus:border-red-600'
                }`}
              />
              {!linkLooksValid && (
                <span className="mt-1 block text-[11px] font-medium text-red-600">
                  Ingresá una URL válida que empiece con https://
                </span>
              )}
            </label>
          </div>

          {/* SERVER-SIDE MERCADO PAGO API & WEBHOOK */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-sky-950">
                <KeyRound className="h-4 w-4 text-sky-700" />
                Credenciales de Cobro Automático Checkout Pro
              </div>
              {tenant?.hasMercadoPagoApiToken && !clearMpApiCreds && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Token guardado (enmascarado)
                </span>
              )}
            </div>

            {!qrSelfCheckoutEnabled && (
              <p className="text-[11px] font-medium text-amber-800">
                El cobro 100% autogestionado con confirmación automática en mesa se activa desde Plan Pro.
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Token de Acceso de Mercado Pago (APP_USR-...)
                <input
                  type="password"
                  value={mpAccessToken}
                  onChange={(e) => setMpAccessToken(e.target.value)}
                  placeholder={
                    tenant?.hasMercadoPagoApiToken
                      ? '•••••••••• (dejar vacío para conservar)'
                      : 'APP_USR-...'
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Clave secreta de notificaciones (opcional)
                <input
                  type="password"
                  value={mpWebhookSecret}
                  onChange={(e) => setMpWebhookSecret(e.target.value)}
                  placeholder={
                    tenant?.hasMercadoPagoWebhookSecret
                      ? '•••••••••• (guardado en servidor)'
                      : 'Clave secreta de notificaciones'
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </label>
            </div>

            <div className="space-y-1">
              <p className="text-[11px] font-semibold text-slate-600">
                URL de Notificaciones Automáticas para configurar en tu cuenta de Mercado Pago:
              </p>
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5">
                <code className="flex-1 truncate font-mono text-[11px] text-slate-700">
                  {webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(webhookUrl);
                    onFeedback('URL de notificaciones de Mercado Pago copiada.');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:underline"
                >
                  <Copy className="h-3 w-3" />
                  Copiar
                </button>
              </div>
            </div>

            {(tenant?.hasMercadoPagoApiToken || tenant?.hasMercadoPagoWebhookSecret) && (
              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-red-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearMpApiCreds}
                  onChange={(e) => setClearMpApiCreds(e.target.checked)}
                />
                <Trash2 className="h-3.5 w-3.5" />
                Eliminar credenciales de Mercado Pago guardadas al guardar
              </label>
            )}
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600">
            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span>
              Tus credenciales se resguardan cifradas en el servidor seguro y nunca se
              exponen al navegador ni a la carta QR pública.
            </span>
          </div>
        </section>

        {/* TRANSFER ALIAS CONFIG */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-200/70 bg-sky-50 text-blue-700">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                Alias de Transferencia del Restaurante
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Mostrá tu Alias bancario o CVU en la carta QR para que el comensal pueda
                copiarlo con un toque y transferir desde su banco o billetera.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700">
              Alias de Transferencia
              <input
                type="text"
                value={transferAlias}
                onChange={(e) => setTransferAlias(e.target.value)}
                placeholder="Ej: PARRILLA.CENTRO.GALICIA"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-xs uppercase text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              CBU / CVU (opcional)
              <input
                type="text"
                value={transferCbu}
                onChange={(e) => setTransferCbu(e.target.value)}
                placeholder="22 dígitos"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-xs text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <label className="block text-xs font-semibold text-slate-700">
            Banco y Titular de la cuenta (opcional)
            <input
              type="text"
              value={transferBankName}
              onChange={(e) => setTransferBankName(e.target.value)}
              placeholder="Ej: Banco Galicia · Resto Centro SRL"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </label>
        </section>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Guardando configuración...' : 'Guardar Medios de Pago'}
        </button>
      </form>

      {/* LIVE QR PREVIEW & PENDING QR PAYMENTS */}
      <aside className="lg:col-span-5 space-y-4">
        {pendingIntents.length > 0 && (
          <div className="rounded-2xl border border-sky-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
            <h3 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
              Cobros QR Pendientes de Conciliación ({pendingIntents.length})
            </h3>
            <p className="text-xs leading-relaxed text-slate-500">
              Si un cliente pagó desde la mesa en modo prueba o demoró la confirmación automática, podés
              confirmarlo manualmente acá para marcar los pedidos como pagados y registrar en caja.
            </p>
            <div className="space-y-2">
              {pendingIntents.map((intent) => (
                <div
                  key={intent.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-mono font-bold text-slate-900 tabular-nums">
                      Mesa {intent.tableCode} · {formatARS(intent.totalCents)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {intent.provider === 'mercadopago_simulated'
                        ? 'Modo Prueba'
                        : 'Mercado Pago Automático'}{' '}
                      · {new Date(intent.createdAt).toLocaleTimeString('es-AR')}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={confirmingIntentId === intent.id}
                    onClick={() => void handleConfirmQrPayment(intent.id)}
                    className="min-h-[34px] rounded-lg bg-sky-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
                  >
                    Confirmar
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-blue-700" />
              <h3 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                Vista Previa en Carta QR
              </h3>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                previewHasMp
                  ? 'border-sky-200 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-slate-100 text-slate-600'
              }`}
            >
              {previewHasMp ? (
                <>
                  <Eye className="h-3 w-3" />
                  Mercado Pago visible
                </>
              ) : (
                <>
                  <EyeOff className="h-3 w-3" />
                  Mercado Pago oculto
                </>
              )}
            </span>
          </div>

          <p className="text-xs text-slate-500">
            Así verá los modos de pago un cliente que escanee el QR de una mesa en{' '}
            <strong>{tenant?.name || 'tu restaurante'}</strong>:
          </p>

          <div className="space-y-2.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-bold text-slate-900">
                Efectivo o Tarjeta en Mesa
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Siempre disponible al pedir la cuenta al mozo.
              </p>
            </div>

            {previewHasTransfer ? (
              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-blue-950">
                    Transferencia Bancaria
                  </span>
                  <CheckCircle2 className="h-3.5 w-3.5 text-blue-700" />
                </div>
                {transferAlias.trim() && (
                  <p className="font-mono text-xs font-bold text-blue-900">
                    Alias: {transferAlias.trim()}
                  </p>
                )}
                {transferCbu.trim() && (
                  <p className="font-mono text-[11px] text-blue-800">
                    CBU/CVU: {transferCbu.trim()}
                  </p>
                )}
                {transferBankName.trim() && (
                  <p className="text-[11px] text-slate-600">{transferBankName.trim()}</p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 p-3 text-[11px] text-slate-400">
                Alias de transferencia no configurado todavía.
              </div>
            )}

            {previewHasMp ? (
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-sky-950">
                    Checkout QR Mercado Pago
                  </span>
                  <CheckCircle2 className="h-3.5 w-3.5 text-sky-700" />
                </div>
                {(tenant?.hasMercadoPagoApiToken || mpAccessToken.trim()) && !clearMpApiCreds && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    Cobro automático en mesa activo
                  </p>
                )}
                {mercadoPagoAccount.trim() && (
                  <p className="font-mono text-xs font-semibold text-sky-900">
                    Cuenta/Alias MP: {mercadoPagoAccount.trim()}
                  </p>
                )}
                {mercadoPagoLink.trim() && (
                  <p className="truncate font-mono text-[11px] text-sky-700">
                    Link activo: {mercadoPagoLink.trim()}
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-3 text-[11px] text-slate-500">
                <strong>Mercado Pago oculto:</strong> el comensal NO verá ninguna opción de
                Mercado Pago en la carta QR hasta que actives el selector y cargues tu cuenta.
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

