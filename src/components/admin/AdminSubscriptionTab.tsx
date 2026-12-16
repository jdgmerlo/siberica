import { ArrowRight, Check, Clock, CreditCard, ExternalLink, Lock } from 'lucide-react';
import type { FormEvent } from 'react';
import {
  PLAN_FEATURE_LABELS,
  formatARS,
  type BillingCycle,
  type PlanChangeRequestRecord,
  type SaasPlanRecord,
  type SubscriptionInvoiceRecord,
  type Tenant,
  type TenantEntitlements,
} from '../../types.ts';

interface AdminSubscriptionTabProps {
  tenant: Tenant | null;
  entitlements: TenantEntitlements | null;
  availablePlans: SaasPlanRecord[];
  planChangeRequests: PlanChangeRequestRecord[];
  pendingPlanRequest: PlanChangeRequestRecord | null;
  subInvoices: SubscriptionInvoiceRecord[];
  subBusy: boolean;
  cancellingPlanReq: boolean;
  checkoutPlanCode: string;
  checkoutCycle: BillingCycle;
  checkoutGateway: 'card_recurring' | 'mercadopago_saas' | 'transfer';
  checkoutCardLast4: string;
  checkoutEmail: string;
  planRequestNotes: string;
  subCheckoutUrl: string | null;
  onSetCheckoutPlanCode: (code: string) => void;
  onSetCheckoutCycle: (cycle: BillingCycle) => void;
  onSetCheckoutGateway: (gw: 'card_recurring' | 'mercadopago_saas' | 'transfer') => void;
  onSetCheckoutCardLast4: (val: string) => void;
  onSetCheckoutEmail: (val: string) => void;
  onSetPlanRequestNotes: (val: string) => void;
  onToggleAutoRenew: (next: boolean) => void;
  onCancelPlanRequest: (id: number) => void;
  onCheckoutSubscription: (e: FormEvent) => void;
}

export function AdminSubscriptionTab({
  tenant,
  entitlements,
  availablePlans,
  planChangeRequests,
  pendingPlanRequest,
  subInvoices,
  subBusy,
  cancellingPlanReq,
  checkoutPlanCode,
  checkoutCycle,
  checkoutGateway,
  checkoutCardLast4,
  checkoutEmail,
  planRequestNotes,
  subCheckoutUrl,
  onSetCheckoutPlanCode,
  onSetCheckoutCycle,
  onSetCheckoutGateway,
  onSetCheckoutCardLast4,
  onSetCheckoutEmail,
  onSetPlanRequestNotes,
  onToggleAutoRenew,
  onCancelPlanRequest,
  onCheckoutSubscription,
}: AdminSubscriptionTabProps) {
  const currentPlanCode = entitlements?.plan.code || tenant?.plan || 'Pro';
  const isSwitchingPlan = checkoutPlanCode.toLowerCase() !== currentPlanCode.toLowerCase();
  const localVer = tenant?.appVersion || entitlements?.appVersion || '1.0.0';
  const latestVer = entitlements?.systemVersion || localVer;
  const outdated = localVer !== latestVer;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  Suscripción Actual
                </p>
                <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
                  {entitlements?.plan.name || tenant?.plan || 'Pro'}
                </h2>
                <p className="text-xs text-slate-500">{entitlements?.plan.tagline || ''}</p>
              </div>
              <span
                className={`rounded-md border px-2.5 py-1 text-[11px] font-bold uppercase ${
                  entitlements?.subscriptionStatus === 'active'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : entitlements?.subscriptionStatus === 'trialing'
                      ? 'border-sky-200 bg-sky-50 text-sky-700'
                      : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {entitlements?.subscriptionStatus === 'trialing'
                  ? 'En Trial'
                  : entitlements?.subscriptionStatus === 'past_due'
                    ? 'Pago pendiente'
                    : entitlements?.subscriptionStatus === 'cancelled'
                      ? 'Cancelada'
                      : 'Activa'}
              </span>
            </div>

            {entitlements && (
              <>
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs space-y-1">
                  <p>
                    Ciclo contratado:{' '}
                    <strong>{entitlements.billingCycle === 'annual' ? 'Anual' : 'Mensual'}</strong>
                  </p>
                  <p>
                    Medio de cobro:{' '}
                    <strong>{entitlements.paymentMethodLabel || 'Sin configurar'}</strong>
                  </p>
                  {entitlements.trialEndsAt && (
                    <p>
                      Fin de prueba:{' '}
                      <strong>
                        {new Date(entitlements.trialEndsAt).toLocaleDateString('es-AR')}
                      </strong>{' '}
                      ({entitlements.daysLeftInTrial ?? 0} días restantes)
                    </p>
                  )}
                  {entitlements.currentPeriodEnd && !entitlements.trialEndsAt && (
                    <p>
                      Próximo vencimiento:{' '}
                      <strong>
                        {new Date(entitlements.currentPeriodEnd).toLocaleDateString('es-AR')}
                      </strong>
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
                  <span className="font-semibold text-slate-700">
                    Renovación automática: {entitlements.autoRenew ? 'Activada' : 'Pausada'}
                  </span>
                  <button
                    type="button"
                    disabled={subBusy}
                    onClick={() => onToggleAutoRenew(!entitlements.autoRenew)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {entitlements.autoRenew ? 'Pausar renovación' : 'Reactivar renovación'}
                  </button>
                </div>

                <div className="space-y-2.5 border-t border-slate-100 pt-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Consumo vs Límites del Plan
                  </p>
                  {[
                    {
                      label: 'Sucursales',
                      used: entitlements.usage.branchesCount,
                      max: entitlements.plan.limitsJson.maxBranches,
                    },
                    {
                      label: 'Mesas QR físicas',
                      used: entitlements.usage.tablesCount,
                      max: entitlements.plan.limitsJson.maxTables,
                    },
                    {
                      label: 'Platos en Carta',
                      used: entitlements.usage.productsCount,
                      max: entitlements.plan.limitsJson.maxProducts,
                    },
                    {
                      label: 'Usuarios del equipo',
                      used: entitlements.usage.staffUsersCount,
                      max: entitlements.plan.limitsJson.maxStaffUsers,
                    },
                    {
                      label: `Consultas IA (${entitlements.usage.aiUsageMonth})`,
                      used: entitlements.usage.aiUsageCount,
                      max: entitlements.plan.limitsJson.monthlyAiRequests,
                    },
                  ].map((m) => {
                    const pct =
                      m.max > 0 ? Math.min(100, Math.round((m.used / m.max) * 100)) : 100;
                    return (
                      <div key={m.label} className="space-y-1 text-xs">
                        <div className="flex justify-between font-medium text-slate-700">
                          <span>{m.label}</span>
                          <span className="font-mono font-bold tabular-nums">
                            {m.used} / {m.max}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full ${
                              m.max === 0 || pct >= 90 ? 'bg-amber-600' : 'bg-blue-700'
                            }`}
                            style={{ width: `${m.max === 0 ? 0 : pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Módulos Estratégicos Activos
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 text-xs">
                    {[
                      { label: 'SIBERICA Brain (Piloto Automático)', enabled: entitlements.plan.featuresJson.sibericaBrain, tier: 'Enterprise' },
                      { label: 'Pulso Móvil Ejecutivo (/pulso)', enabled: entitlements.plan.featuresJson.executivePulse, tier: 'Enterprise' },
                      { label: 'Resumen Nocturno por WhatsApp ($0 en Caja)', enabled: entitlements.plan.featuresJson.executivePulse, tier: 'Enterprise' },
                      { label: 'Multi-Sucursal', enabled: entitlements.plan.featuresJson.multiBranch, tier: 'Enterprise' },
                      { label: 'Ofertas Flash en Vivo', enabled: entitlements.plan.featuresJson.flashOffers, tier: 'Pro+' },
                      { label: 'Mozo IA + Importador IA', enabled: entitlements.plan.featuresJson.aiAssistant, tier: 'Pro+' },
                      { label: 'Facturación ARCA A/B/C + NC', enabled: entitlements.plan.featuresJson.cashAndBilling, tier: 'Pro+' },
                      { label: 'Delivery 0% + Reservas & Maps', enabled: entitlements.plan.featuresJson.onlineDeliveryStore, tier: 'Pro+' },
                    ].map((mod) => (
                      <div
                        key={mod.label}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5"
                      >
                        <span className="flex items-center gap-1.5 font-medium text-slate-800">
                          {mod.enabled ? (
                            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          <span className={mod.enabled ? 'text-slate-900' : 'text-slate-400'}>
                            {mod.label}
                          </span>
                        </span>
                        <span
                          className={`font-mono text-[10px] font-bold ${
                            mod.enabled ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {mod.enabled ? 'Activo' : mod.tier}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  Versión del Sistema
                </p>
                <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                  Local en v{localVer}
                </h3>
              </div>
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${
                  outdated
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                {outdated ? `Disponible v${latestVer}` : 'Al día'}
              </span>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs space-y-1 text-slate-700">
              <p>
                Versión instalada en tu local: <strong className="font-mono">v{localVer}</strong>
              </p>
              <p>
                Última versión publicada: <strong className="font-mono">v{latestVer}</strong>
              </p>
              {entitlements?.systemVersionNotes && (
                <p className="pt-1 text-slate-600">Novedades: {entitlements.systemVersionNotes}</p>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 space-y-5">
          {pendingPlanRequest && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">
                      Solicitud de cambio de plan pendiente de aprobación del Owner
                    </p>
                    <p className="mt-0.5 text-xs text-amber-950">
                      Solicitaste pasar de{' '}
                      <strong className="font-mono">{pendingPlanRequest.currentPlanCode}</strong> a{' '}
                      <strong className="font-mono">
                        {pendingPlanRequest.requestedPlanCode}
                      </strong>{' '}
                      ({pendingPlanRequest.billingCycle === 'annual' ? 'Anual' : 'Mensual'}). El
                      nuevo plan se activará en tu cuenta ni bien el Owner lo confirme.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={cancellingPlanReq}
                  onClick={() => onCancelPlanRequest(pendingPlanRequest.id)}
                  className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  {cancellingPlanReq ? 'Cancelando...' : 'Cancelar solicitud'}
                </button>
              </div>
            </div>
          )}

          {!pendingPlanRequest &&
            planChangeRequests[0] &&
            planChangeRequests[0].status === 'rejected' && (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
                <strong>Última solicitud rechazada:</strong> Cambio a{' '}
                <span className="font-mono">{planChangeRequests[0].requestedPlanCode}</span>
                {planChangeRequests[0].reviewNotes
                  ? ` — "${planChangeRequests[0].reviewNotes}"`
                  : ' — Contactá al soporte del SaaS para más detalles.'}
              </div>
            )}

          <form
            onSubmit={onCheckoutSubscription}
            className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                  Solicitar Cambio de Plan o Configurar Cobro
                </h3>
                <p className="text-xs text-slate-500">
                  Los cambios de plan envían una notificación al Owner SaaS y se activan en tu
                  cuenta cuando son confirmados.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => onSetCheckoutCycle('monthly')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    checkoutCycle === 'monthly' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  Mensual
                </button>
                <button
                  type="button"
                  onClick={() => onSetCheckoutCycle('annual')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    checkoutCycle === 'annual' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  Anual (ahorro)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {availablePlans.map((p) => {
                const price =
                  checkoutCycle === 'annual' ? p.annualPriceCents : p.monthlyPriceCents;
                const selected = checkoutPlanCode.toLowerCase() === p.code.toLowerCase();
                const isCurrent = currentPlanCode.toLowerCase() === p.code.toLowerCase();
                const isFree = p.monthlyPriceCents === 0;
                const enabledCount = PLAN_FEATURE_LABELS.filter((f) => p.featuresJson[f.key]).length;
                const highlights = isFree
                  ? ['Carta QR $0 para siempre', 'SIBERICA Go (/go)', 'Caché local offline']
                  : p.featuresJson.sibericaBrain
                    ? [
                        'SIBERICA Brain (Piloto Automático 4 pilares)',
                        'Pulso Móvil (/pulso) + Cierre WhatsApp ($0 en Caja)',
                        `Multi-Sucursal (${p.limitsJson.maxBranches} sedes) + Todo Pro`,
                      ]
                    : [
                        'Ofertas Flash en Vivo + SIBERICA Go',
                        'Salón, Mozos, Cocina KDS & Stock simple',
                        'ARCA A/B/C, Mercado Pago QR, Delivery 0% & Mozo IA',
                      ];

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSetCheckoutPlanCode(p.code)}
                    className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-blue-700 bg-sky-50/70 ring-1 ring-blue-700'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-sm font-extrabold text-slate-900">{p.name}</span>
                        {isCurrent ? (
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            Actual
                          </span>
                        ) : p.isFeatured ? (
                          <span className="rounded bg-blue-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            Popular
                          </span>
                        ) : p.featuresJson.sibericaBrain ? (
                          <span className="rounded bg-[#061B36] px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                            Brain IA
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 font-mono text-lg font-extrabold text-blue-800 tabular-nums">
                        {isFree ? '$0' : formatARS(price)}
                        <span className="text-[11px] font-normal text-slate-500">
                          /{checkoutCycle === 'annual' ? 'año' : 'mes'}
                        </span>
                      </p>
                      <ul className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-700">
                        {highlights.map((h) => (
                          <li key={h} className="flex items-start gap-1.5 leading-snug">
                            <Check className="mt-0.5 h-3 w-3 shrink-0 text-blue-700" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <p className="mt-2.5 border-t border-slate-100 pt-2 font-mono text-[10.5px] text-slate-500 tabular-nums">
                      {p.limitsJson.maxTables} mesas · {p.limitsJson.maxProducts} platos ·{' '}
                      {p.limitsJson.maxBranches} suc. · {enabledCount} módulos
                    </p>
                  </button>
                );
              })}
            </div>

            {(() => {
              const selectedPlanObj = availablePlans.find(
                (p) => p.code.toLowerCase() === checkoutPlanCode.toLowerCase(),
              );
              if (!selectedPlanObj) return null;
              const selectedFeatures = PLAN_FEATURE_LABELS.filter(
                (f) => selectedPlanObj.featuresJson[f.key],
              );
              return (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-slate-900">
                      Módulos incluidos en {selectedPlanObj.name} ({selectedFeatures.length})
                    </p>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {selectedPlanObj.limitsJson.monthlyAiRequests > 0
                        ? `${selectedPlanObj.limitsJson.monthlyAiRequests} consultas IA/mes`
                        : 'Sin IA'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {selectedFeatures.map((feat) => (
                      <div key={feat.key} className="flex items-start gap-1.5 text-[11px] text-slate-700">
                        <Check className="mt-0.5 h-3 w-3 shrink-0 text-blue-700" />
                        <span
                          className={
                            feat.key === 'sibericaBrain' ||
                            feat.key === 'executivePulse' ||
                            feat.key === 'flashOffers'
                              ? 'font-bold text-slate-950'
                              : ''
                          }
                        >
                          {feat.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block text-xs font-semibold text-slate-700">
                Medio de pago
                <select
                  value={checkoutGateway}
                  onChange={(e) =>
                    onSetCheckoutGateway(
                      e.target.value as 'card_recurring' | 'mercadopago_saas' | 'transfer',
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="card_recurring">Tarjeta Débito/Crédito</option>
                  <option value="mercadopago_saas">Mercado Pago Suscripciones</option>
                  <option value="transfer">Transferencia Bancaria</option>
                </select>
              </label>

              {checkoutGateway === 'card_recurring' && (
                <label className="block text-xs font-semibold text-slate-700">
                  Últimos 4 dígitos
                  <input
                    type="text"
                    maxLength={4}
                    value={checkoutCardLast4}
                    onChange={(e) =>
                      onSetCheckoutCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="4242"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </label>
              )}

              <label className="block text-xs font-semibold text-slate-700 sm:col-span-1">
                Correo de facturación
                <input
                  type="email"
                  required
                  value={checkoutEmail}
                  onChange={(e) => onSetCheckoutEmail(e.target.value)}
                  placeholder="admin@restaurante.com"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
            </div>

            {isSwitchingPlan && (
              <label className="block text-xs font-semibold text-slate-700">
                Mensaje para el Owner SaaS (opcional)
                <input
                  type="text"
                  value={planRequestNotes}
                  onChange={(e) => onSetPlanRequestNotes(e.target.value)}
                  placeholder="Ej: Necesitamos activar módulos Pro para el fin de semana"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
            )}

            <button
              type="submit"
              disabled={subBusy}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {isSwitchingPlan ? (
                <ArrowRight className="h-4 w-4" />
              ) : (
                <CreditCard className="h-4 w-4" />
              )}
              {subBusy
                ? 'Enviando...'
                : isSwitchingPlan
                  ? `Solicitar Cambio a Plan ${checkoutPlanCode} (requiere confirmación Owner)`
                  : `Confirmar Medio de Cobro · Plan ${checkoutPlanCode}`}
            </button>

            {subCheckoutUrl && /^https:\/\//i.test(subCheckoutUrl) && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-950 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Autorizá el débito automático mensual/anual en Mercado Pago para finalizar el alta:
                </span>
                <a
                  href={subCheckoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 text-xs font-bold text-white hover:bg-sky-800"
                >
                  Continuar en Mercado Pago
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </form>

          {planChangeRequests.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-3">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Solicitudes de Cambio de Plan ({planChangeRequests.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-100">
                {planChangeRequests.slice(0, 6).map((reqItem) => (
                  <div
                    key={reqItem.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        <span className="font-mono">
                          {reqItem.currentPlanCode} → {reqItem.requestedPlanCode}
                        </span>{' '}
                        ({reqItem.billingCycle === 'annual' ? 'Anual' : 'Mensual'})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {new Date(reqItem.createdAt).toLocaleString('es-AR')}
                        {reqItem.reviewNotes ? ` · ${reqItem.reviewNotes}` : ''}
                      </p>
                    </div>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        reqItem.status === 'approved'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : reqItem.status === 'pending'
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : reqItem.status === 'rejected'
                              ? 'border-red-200 bg-red-50 text-red-700'
                              : 'border-slate-200 bg-slate-100 text-slate-600'
                      }`}
                    >
                      {reqItem.status === 'approved'
                        ? 'Confirmado'
                        : reqItem.status === 'pending'
                          ? 'Pendiente Owner'
                          : reqItem.status === 'rejected'
                            ? 'Rechazado'
                            : 'Cancelado'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-3.5">
              <h3 className="font-display text-sm font-bold tracking-tight text-slate-900">
                Comprobantes de Suscripción SaaS ({subInvoices.length})
              </h3>
            </div>
            {subInvoices.length === 0 ? (
              <p className="px-5 py-6 text-xs text-slate-500">
                Todavía no hay cobros emitidos. Mientras estás en Trial o Starter Free no se genera cargo.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-bold">Fecha</th>
                      <th className="px-4 py-2.5 font-bold">Plan</th>
                      <th className="px-4 py-2.5 font-bold">Referencia</th>
                      <th className="px-4 py-2.5 font-bold">Importe</th>
                      <th className="px-4 py-2.5 font-bold">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {subInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                          {new Date(inv.createdAt).toLocaleDateString('es-AR')}
                        </td>
                        <td className="px-4 py-2.5 font-bold text-slate-900">
                          {inv.planCode} ({inv.billingCycle === 'annual' ? 'Anual' : 'Mensual'})
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">
                          {inv.externalReference}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-blue-800 tabular-nums">
                          {formatARS(inv.amountCents)}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-emerald-700">
                          {inv.status === 'paid' ? 'Pagado' : inv.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
