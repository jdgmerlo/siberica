import {
  Bot,
  Bug,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
} from 'lucide-react';
import type { FormEvent } from 'react';
import {
  formatARS,
  type AuditEntry,
  type BillingCycle,
  type ErrorReportRecord,
  type ErrorReportStatus,
  type SaasPlanRecord,
  type SubscriptionStatus,
  type TenantPlan,
  type TenantStatus,
  type TenantWithStats,
} from '../../types.ts';

const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, { label: string; classes: string }> = {
  trialing: { label: 'Trial', classes: 'border-amber-200 bg-amber-50 text-amber-800' },
  active: { label: 'Suscr. Activa', classes: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  past_due: { label: 'En mora', classes: 'border-red-200 bg-red-50 text-red-700' },
  cancelled: { label: 'Cancelada', classes: 'border-slate-200 bg-slate-100 text-slate-600' },
};

export interface OwnerTenantsTabProps {
  tenants: TenantWithStats[];
  filteredTenants: TenantWithStats[];
  plans: SaasPlanRecord[];
  systemVersion: string;
  systemVersionUpdatedAt: string | null;
  upToDateTenantsCount: number;
  versionDraft: string;
  setVersionDraft: (v: string) => void;
  versionNotesDraft: string;
  setVersionNotesDraft: (v: string) => void;
  publishingVersion: boolean;
  onPublishSystemVersion: (e: FormEvent) => Promise<void>;
  // Create Tenant Form
  name: string;
  setName: (v: string) => void;
  city: string;
  setCity: (v: string) => void;
  plan: TenantPlan;
  setPlan: (v: TenantPlan) => void;
  branchName: string;
  setBranchName: (v: string) => void;
  branchAddress: string;
  setBranchAddress: (v: string) => void;
  adminEmail: string;
  setAdminEmail: (v: string) => void;
  adminPassword: string;
  setAdminPassword: (v: string) => void;
  showAdminPassword: boolean;
  setShowAdminPassword: (updater: (prev: boolean) => boolean) => void;
  onCreateTenant: (e: FormEvent) => Promise<void>;
  // Search & Filters
  tenantSearch: string;
  setTenantSearch: (v: string) => void;
  tenantStatusFilter: 'all' | TenantStatus;
  setTenantStatusFilter: (v: 'all' | TenantStatus) => void;
  tenantPlanFilter: string;
  setTenantPlanFilter: (v: string) => void;
  // Tenant row actions
  onOpenEditModal: (t: TenantWithStats) => void;
  onOpenAiSettingsModal: (t: TenantWithStats) => void;
  onOpenResetModal: (t: TenantWithStats) => void;
  onOpenDeleteModal: (t: TenantWithStats) => void;
  onToggleTenantStatus: (tenantId: number, status: TenantStatus) => Promise<void>;
  // Inline subscription & credentials editors
  editingSubTenantId: number | null;
  setEditingSubTenantId: (v: number | null) => void;
  subPlanCode: string;
  setSubPlanCode: (v: string) => void;
  subStatus: SubscriptionStatus;
  setSubStatus: (v: SubscriptionStatus) => void;
  subCycle: BillingCycle;
  setSubCycle: (v: BillingCycle) => void;
  subExtendDays: string;
  setSubExtendDays: (v: string) => void;
  subAutoRenew: boolean;
  setSubAutoRenew: (v: boolean) => void;
  onSaveTenantSubscription: (e: FormEvent, tenantId: number) => Promise<void>;
  editingCredsTenantId: number | null;
  setEditingCredsTenantId: (v: number | null) => void;
  credEmail: string;
  setCredEmail: (v: string) => void;
  credPassword: string;
  setCredPassword: (v: string) => void;
  onSaveCredentials: (e: FormEvent, tenantId: number) => Promise<void>;
  // Errors & Audit logs
  filteredErrors: ErrorReportRecord[];
  errorTenantFilter: string;
  setErrorTenantFilter: (v: string) => void;
  onErrorReportStatus: (reportId: number, status: ErrorReportStatus) => Promise<void>;
  auditLogs: AuditEntry[];
}

export function OwnerTenantsTab({
  tenants,
  filteredTenants,
  plans,
  systemVersion,
  systemVersionUpdatedAt,
  upToDateTenantsCount,
  versionDraft,
  setVersionDraft,
  versionNotesDraft,
  setVersionNotesDraft,
  publishingVersion,
  onPublishSystemVersion,
  name,
  setName,
  city,
  setCity,
  plan,
  setPlan,
  branchName,
  setBranchName,
  branchAddress,
  setBranchAddress,
  adminEmail,
  setAdminEmail,
  adminPassword,
  setAdminPassword,
  showAdminPassword,
  setShowAdminPassword,
  onCreateTenant,
  tenantSearch,
  setTenantSearch,
  tenantStatusFilter,
  setTenantStatusFilter,
  tenantPlanFilter,
  setTenantPlanFilter,
  onOpenEditModal,
  onOpenAiSettingsModal,
  onOpenResetModal,
  onOpenDeleteModal,
  onToggleTenantStatus,
  editingSubTenantId,
  setEditingSubTenantId,
  subPlanCode,
  setSubPlanCode,
  subStatus,
  setSubStatus,
  subCycle,
  setSubCycle,
  subExtendDays,
  setSubExtendDays,
  subAutoRenew,
  setSubAutoRenew,
  onSaveTenantSubscription,
  editingCredsTenantId,
  setEditingCredsTenantId,
  credEmail,
  setCredEmail,
  credPassword,
  setCredPassword,
  onSaveCredentials,
  filteredErrors,
  errorTenantFilter,
  setErrorTenantFilter,
  onErrorReportStatus,
  auditLogs,
}: OwnerTenantsTabProps) {
  const planOptions =
    plans.length > 0
      ? plans
      : [
          { code: 'Starter', name: 'Starter Free' },
          { code: 'Pro', name: 'Pro' },
          { code: 'Enterprise', name: 'Enterprise' },
        ];

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-blue-700" />
              <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                Versión del Sistema
              </h2>
              <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-800">
                Actual: v{systemVersion}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Cuando publiques un número de versión nuevo, los restaurantes con una versión
              anterior se actualizarán automáticamente en silencio apenas estén Online.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono font-semibold text-slate-700">
              {upToDateTenantsCount} de {tenants.length} locales en v{systemVersion}
            </span>
            {systemVersionUpdatedAt && (
              <span className="text-[11px] text-slate-500">
                Publicada: {new Date(systemVersionUpdatedAt).toLocaleString('es-AR')}
              </span>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => void onPublishSystemVersion(e)}
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end"
        >
          <label className="block text-xs font-semibold text-slate-700 sm:col-span-3">
            Número de versión
            <input
              type="text"
              required
              value={versionDraft}
              onChange={(e) => setVersionDraft(e.target.value)}
              placeholder="Ej: 1.1.0"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm font-bold text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700 sm:col-span-6">
            Novedades de la versión (visible para los locales)
            <input
              type="text"
              value={versionNotesDraft}
              onChange={(e) => setVersionNotesDraft(e.target.value)}
              placeholder="Ej: Mejoras en facturación, rapidez de salón y nuevas funciones"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </label>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={publishingVersion}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#061B36] px-4 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5 text-sky-400" />
              {publishingVersion ? 'Publicando...' : 'Publicar nueva versión'}
            </button>
          </div>
        </form>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={(e) => void onCreateTenant(e)}
          className="lg:col-span-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3 h-fit"
        >
          <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
            Alta de Restaurante
          </h2>

          <label className="block text-xs font-semibold text-slate-700">
            Nombre comercial
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Parrilla Don Julio"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-slate-700">
              Ciudad
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Plan SaaS
              <select
                value={plan}
                onChange={(e) => setPlan(e.target.value as TenantPlan)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              >
                {planOptions.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700">
              Sucursal inicial
              <input
                type="text"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Dirección (opcional)
              <input
                type="text"
                value={branchAddress}
                onChange={(e) => setBranchAddress(e.target.value)}
                placeholder="Ej: Av. Rafael Núñez 4120"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="border-t border-slate-100 pt-3 space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
              Acceso inicial del restaurante
            </p>
            <label className="block text-xs font-semibold text-slate-700">
              Correo de ingreso (Admin)
              <input
                type="email"
                required
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin@restaurante.com"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              Contraseña inicial (mínimo 6 caracteres)
              <div className="relative mt-1">
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 pr-10 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-800"
                  title={showAdminPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                >
                  {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {adminPassword.length > 0 && adminPassword.length < 6 && (
                <span className="mt-1 block text-[11px] font-medium text-amber-700">
                  Faltan {6 - adminPassword.length} caracteres más
                </span>
              )}
            </label>
          </div>

          <button
            type="submit"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-4 w-4" />
            Crear Restaurante
          </button>
        </form>

        <div className="lg:col-span-8 space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                Restaurantes Registrados ({filteredTenants.length}
                {filteredTenants.length !== tenants.length ? ` de ${tenants.length}` : ''})
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[210px] flex-1 sm:flex-initial">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={tenantSearch}
                    onChange={(e) => setTenantSearch(e.target.value)}
                    placeholder="Buscar nombre, ciudad, slug o email..."
                    className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <select
                  value={tenantStatusFilter}
                  onChange={(e) => setTenantStatusFilter(e.target.value as 'all' | TenantStatus)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-blue-700 focus:outline-none"
                >
                  <option value="all">Todos los estados</option>
                  <option value="active">Activos</option>
                  <option value="suspended">Suspendidos</option>
                </select>
                <select
                  value={tenantPlanFilter}
                  onChange={(e) => setTenantPlanFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-blue-700 focus:outline-none"
                >
                  <option value="all">Todos los planes</option>
                  {planOptions.map((p) => (
                    <option key={p.code} value={p.code}>
                      Plan {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {tenants.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                No hay restaurantes cargados todavía. Creá tu primer restaurante con su correo y
                contraseña para empezar.
              </div>
            ) : filteredTenants.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center space-y-2">
                <p className="text-xs font-medium text-slate-600">
                  Ningún restaurante coincide con los filtros actuales.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setTenantSearch('');
                    setTenantStatusFilter('all');
                    setTenantPlanFilter('all');
                  }}
                  className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Limpiar filtros
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredTenants.map((t) => {
                  const subBadge =
                    SUBSCRIPTION_STATUS_LABELS[t.subscriptionStatus || 'active'] ||
                    SUBSCRIPTION_STATUS_LABELS.active;
                  const expiryIso =
                    t.subscriptionStatus === 'trialing' ? t.trialEndsAt : t.currentPeriodEnd;
                  return (
                    <div
                      key={t.id}
                      className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-400 tabular-nums">
                              #{t.id}
                            </span>
                            <h3 className="text-base font-bold text-slate-900">{t.name}</h3>
                            <span className="text-xs text-slate-400" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono text-xs font-semibold text-slate-700">
                              {t.plan} / {t.billingCycle === 'annual' ? 'Anual' : 'Mensual'}
                            </span>
                            <span className="text-xs text-slate-400" aria-hidden="true">
                              ·
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                t.status === 'active' ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {t.status === 'active' ? 'Activo' : 'Suspendido'}
                            </span>
                            <span className="text-xs text-slate-400" aria-hidden="true">
                              ·
                            </span>
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${subBadge.classes}`}
                            >
                              {subBadge.label}
                            </span>
                            {t.aiOverrideJson && t.aiOverrideJson.mode !== 'inherit' && (
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                                  t.aiOverrideJson.aiEnabled === false
                                    ? 'border-slate-300 bg-slate-100 text-slate-600'
                                    : t.aiOverrideJson.mode === 'local'
                                      ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                                      : 'border-sky-200 bg-sky-50 text-blue-800'
                                }`}
                                title={
                                  t.aiOverrideJson.mode === 'local'
                                    ? `Servidor local: ${t.aiOverrideJson.localBaseUrl || ''}`
                                    : `Modelo nube: ${t.aiOverrideJson.onlineChatModel || ''}`
                                }
                              >
                                {t.aiOverrideJson.aiEnabled === false
                                  ? 'IA Desactivada'
                                  : t.aiOverrideJson.mode === 'local'
                                    ? 'IA Local Dedicada'
                                    : 'IA Nube Dedicada'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {t.city} <span aria-hidden="true">·</span>{' '}
                            <span className="font-mono">/pedir/{t.slug}</span>{' '}
                            <span aria-hidden="true">·</span> {t.branchesCount} suc.{' '}
                            <span aria-hidden="true">·</span> {t.tablesCount} mesas{' '}
                            <span aria-hidden="true">·</span> {t.productsCount} platos{' '}
                            <span aria-hidden="true">·</span> {t.staffCount ?? 1} usuarios{' '}
                            <span aria-hidden="true">·</span>{' '}
                            <span className="font-mono font-semibold text-blue-800">
                              {formatARS(t.revenueCents)}
                            </span>
                            {expiryIso
                              ? ` · Vence ${new Date(expiryIso).toLocaleDateString('es-AR')}`
                              : ''}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {t.adminEmail ? `Admin: ${t.adminEmail}` : 'Sin admin asignado'}
                            {' · '}
                            {(t.appVersion || '1.0.0') === systemVersion
                              ? `v${t.appVersion || '1.0.0'} (Actualizado)`
                              : `v${t.appVersion || '1.0.0'} (Auto-sync v${systemVersion})`}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenEditModal(t)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <Pencil className="h-3.5 w-3.5 text-blue-700" />
                            Editar
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenAiSettingsModal(t)}
                            title="Config. SaaS y Motor IA exclusivo para este restaurante (Local Ollama o Nube)"
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 whitespace-nowrap shrink-0"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-700" />
                            Config. SaaS
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (editingSubTenantId === t.id) {
                                setEditingSubTenantId(null);
                              } else {
                                setEditingSubTenantId(t.id);
                                setEditingCredsTenantId(null);
                                setSubPlanCode(t.plan);
                                setSubStatus(t.subscriptionStatus || 'active');
                                setSubCycle(t.billingCycle || 'monthly');
                                setSubExtendDays('0');
                                setSubAutoRenew(t.autoRenew !== false);
                              }
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <CreditCard className="h-3.5 w-3.5 text-blue-700" />
                            Plan &amp; Cobro
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (editingCredsTenantId === t.id) {
                                setEditingCredsTenantId(null);
                              } else {
                                setEditingCredsTenantId(t.id);
                                setEditingSubTenantId(null);
                                setCredEmail(t.adminEmail || '');
                                setCredPassword('');
                              }
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <KeyRound className="h-3.5 w-3.5 text-blue-700" />
                            Acceso
                          </button>

                          <a
                            href={`/admin?tenantId=${t.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            Admin
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <a
                            href={`/waiter?tenantId=${t.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            Mozos
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <a
                            href={`/kitchen?tenantId=${t.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            Cocina
                            <ExternalLink className="h-3 w-3" />
                          </a>

                          <button
                            type="button"
                            onClick={() =>
                              void onToggleTenantStatus(
                                t.id,
                                t.status === 'active' ? 'suspended' : 'active',
                              )
                            }
                            className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            {t.status === 'active' ? 'Suspender' : 'Activar'}
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenResetModal(t)}
                            title="Borrar menús, mozos, mesas, pedidos y reestablecer parámetros a cero conservando los datos básicos del restaurante"
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="h-3.5 w-3.5 text-amber-700" />
                            Limpiar
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenDeleteModal(t)}
                            title="Eliminar restaurante permanentemente"
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Eliminar
                          </button>
                        </div>
                      </div>

                      {editingSubTenantId === t.id && (
                        <form
                          onSubmit={(e) => void onSaveTenantSubscription(e, t.id)}
                          className="grid grid-cols-1 gap-2 rounded-xl border border-sky-200 bg-sky-50/40 p-3 sm:grid-cols-5"
                        >
                          <select
                            value={subPlanCode}
                            onChange={(e) => setSubPlanCode(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                          >
                            {plans.map((p) => (
                              <option key={p.code} value={p.code}>
                                Plan {p.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={subStatus}
                            onChange={(e) => setSubStatus(e.target.value as SubscriptionStatus)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="trialing">Prueba (Trial)</option>
                            <option value="active">Activa</option>
                            <option value="past_due">En Mora</option>
                            <option value="cancelled">Cancelada</option>
                          </select>
                          <select
                            value={subCycle}
                            onChange={(e) => setSubCycle(e.target.value as BillingCycle)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="monthly">Mensual</option>
                            <option value="annual">Anual</option>
                          </select>
                          <input
                            type="number"
                            min={0}
                            max={365}
                            value={subExtendDays}
                            onChange={(e) => setSubExtendDays(e.target.value)}
                            placeholder="+ Días"
                            title="Días adicionales de período o trial"
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                          />
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                              <input
                                type="checkbox"
                                checked={subAutoRenew}
                                onChange={(e) => setSubAutoRenew(e.target.checked)}
                              />
                              Auto
                            </label>
                            <button
                              type="submit"
                              className="flex-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
                            >
                              Guardar
                            </button>
                          </div>
                        </form>
                      )}

                      {editingCredsTenantId === t.id && (
                        <form
                          onSubmit={(e) => void onSaveCredentials(e, t.id)}
                          className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3"
                        >
                          <input
                            type="email"
                            required
                            value={credEmail}
                            onChange={(e) => setCredEmail(e.target.value)}
                            placeholder="admin@restaurante.com"
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                          />
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={credPassword}
                            onChange={(e) => setCredPassword(e.target.value)}
                            placeholder="Nueva contraseña (mín. 6)"
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                          />
                          <button
                            type="submit"
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            Guardar Credenciales
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* GLOBAL SAAS ERROR REPORTS SECTION */}
          <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <Bug className="h-4 w-4 text-red-700" />
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                  Reportes de Fallos SaaS por Restaurante ({filteredErrors.length})
                </h3>
              </div>
              <select
                value={errorTenantFilter}
                onChange={(e) => setErrorTenantFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs text-slate-700 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              >
                <option value="all">Todos los restaurantes</option>
                <option value="global">Plataforma Global</option>
                {tenants.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            {filteredErrors.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                Sin fallos reportados en esta vista. Todos los errores de consola o pantalla que
                reporten los restaurantes aparecerán aquí identificados por local.
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                {filteredErrors.map((rep) => (
                  <div key={rep.id} className="p-4 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">#{rep.id}</span>
                        <span className="rounded-md bg-slate-900 px-2 py-0.5 font-semibold text-white">
                          {rep.tenantName}
                        </span>
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                          /{rep.sourceApp} · {rep.severity}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {new Date(rep.createdAt).toLocaleString('es-AR')}
                      </span>
                    </div>

                    <p className="rounded-lg border border-red-100 bg-red-50/70 px-3 py-2 font-medium text-red-900 break-words">
                      {rep.message}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        Reportado por: <strong className="text-slate-700">{rep.reporterEmail}</strong>{' '}
                        · URL: <code className="font-mono">{rep.urlPath}</code>
                        {rep.userNotes ? ` · Nota: "${rep.userNotes}"` : ''}
                      </span>

                      <div className="flex items-center gap-1.5">
                        {rep.status === 'resolved' ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            Resuelto
                          </span>
                        ) : (
                          <>
                            {rep.status === 'new' && (
                              <button
                                type="button"
                                onClick={() => void onErrorReportStatus(rep.id, 'investigating')}
                                className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 hover:bg-amber-100"
                              >
                                En revisión
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void onErrorReportStatus(rep.id, 'resolved')}
                              className="rounded-md bg-emerald-700 px-2.5 py-0.5 font-semibold text-white hover:bg-emerald-800"
                            >
                              Marcar Resuelto
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Últimos Eventos del Sistema
              </h3>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <div key={log.id} className="px-4 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-blue-800">{log.action}</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {new Date(log.timestamp).toLocaleString('es-AR')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-600">{log.details}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
