import {
  Activity,
  Building2,
  CreditCard,
  ExternalLink,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  RefreshCw,
  SlidersHorizontal,
  Tag,
  X,
} from 'lucide-react';
import { ChangePasswordModal } from './ChangePasswordModal.tsx';
import { InlineErrorAlert } from './ErrorReporterProvider.tsx';
import { OwnerSaasSettingsModal } from './OwnerSaasSettingsModal.tsx';
import { OwnerTelemetrySection } from './OwnerTelemetrySection.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { SibericaLogo } from './SibericaLogo.tsx';
import { OwnerAuthView } from './owner/OwnerAuthView.tsx';
import { OwnerBillingTab } from './owner/OwnerBillingTab.tsx';
import { OwnerKpiStrip } from './owner/OwnerKpiStrip.tsx';
import { OwnerPlansTab } from './owner/OwnerPlansTab.tsx';
import { OwnerTenantModals } from './owner/OwnerTenantModals.tsx';
import { OwnerTenantsTab } from './owner/OwnerTenantsTab.tsx';
import { PendingPlanRequestsBanner } from './owner/PendingPlanRequestsBanner.tsx';
import { useOwnerConsole } from './owner/useOwnerConsole.ts';

export function OwnerApp() {
  const vm = useOwnerConsole();

  if (vm.ownerHydrating && (!vm.ownerToken || !vm.ownerUser)) {
    return (
      <div className="min-h-screen bg-[#061B36] text-white flex flex-col items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/10 bg-[#0C284D] px-8 py-7 text-center shadow-xl">
          <SibericaLogo variant="dark" size="md" moduleLabel="Owner" />
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
          <p className="text-xs font-semibold text-slate-300">
            Verificando sesión de Owner...
          </p>
        </div>
      </div>
    );
  }

  if (!vm.ownerToken || !vm.ownerUser) {
    return (
      <OwnerAuthView
        authStatus={vm.authStatus}
        authEmail={vm.authEmail}
        setAuthEmail={vm.setAuthEmail}
        authPassword={vm.authPassword}
        setAuthPassword={vm.setAuthPassword}
        authConfirmPassword={vm.authConfirmPassword}
        setAuthConfirmPassword={vm.setAuthConfirmPassword}
        showAuthPassword={vm.showAuthPassword}
        setShowAuthPassword={vm.setShowAuthPassword}
        rememberOwner={vm.rememberOwner}
        setRememberOwner={vm.setRememberOwner}
        hasSavedOwner={vm.hasSavedOwner}
        onForgetSavedOwner={vm.handleForgetSavedOwner}
        authSubmitting={vm.authSubmitting}
        authError={vm.authError}
        onClearAuthError={() => vm.setAuthError(null)}
        onSubmit={(e) => void vm.handleOwnerAuthSubmit(e)}
      />
    );
  }

  const ownerNavItems = [
    { id: 'tenants' as const, label: 'Restaurantes & Fallos', count: vm.tenants.length, icon: Building2 },
    {
      id: 'telemetry' as const,
      label: 'Control & Telemetría',
      count: vm.telemetryReport?.summary.errorsCriticalOpen || 0,
      highlight: (vm.telemetryReport?.summary.errorsCriticalOpen || 0) > 0,
      icon: Activity,
    },
    { id: 'plans' as const, label: 'Planes & Precios', count: vm.plans.length, icon: Layers },
    {
      id: 'billing' as const,
      label: 'Cobros & Solicitudes',
      count:
        vm.pendingPlanRequests.length > 0 ? vm.pendingPlanRequests.length : vm.newLeadsCount,
      highlight: vm.pendingPlanRequests.length > 0,
      icon: CreditCard,
    },
  ];

  const activeOwnerNavLabel =
    ownerNavItems.find((n) => n.id === vm.activeTab)?.label || 'Consola Owner';

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex">
      {/* MOBILE SIDEBAR OVERLAY */}
      {vm.mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => vm.setMobileNavOpen(false)}
        />
      )}

      {/* OBSIDIAN LEFT SIDEBAR */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col justify-between border-r border-white/10 bg-[#061B36] text-slate-300 transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          vm.mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col overflow-y-auto">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <a href="/" className="whitespace-nowrap shrink-0">
              <SibericaLogo variant="dark" size="md" moduleLabel="Owner" />
            </a>
            <button
              type="button"
              onClick={() => vm.setMobileNavOpen(false)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="px-3 py-4 space-y-1">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Gobierno SaaS
            </p>
            {ownerNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = vm.activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    vm.setActiveTab(item.id);
                    vm.setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.count > 0 && (
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        isActive
                          ? 'text-sky-100'
                          : item.highlight
                            ? 'text-amber-400 font-bold'
                            : 'text-slate-400'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="border-t border-white/10 px-3 py-4 space-y-1">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Accesos Directos
            </p>
            <a
              href="/saas"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white"
            >
              <span>Web Comercial (/saas)</span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
            </a>
            <a
              href="/admin"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white"
            >
              <span>Admin Restaurante</span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
            </a>
            <button
              type="button"
              onClick={() => {
                vm.setAiSettingsTenant(null);
                vm.setSaasSettingsOpen(true);
                vm.setMobileNavOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
              <span>Configuración SaaS &amp; IA</span>
            </button>
          </div>
        </div>

        <div className="border-t border-white/10 p-4 space-y-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-white">{vm.ownerUser.email}</p>
            <p className="text-[11px] text-slate-400">Owner SaaS Global</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => vm.setChangePwdOpen(true)}
              className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
            >
              <KeyRound className="h-3 w-3 text-sky-400" />
              Clave
            </button>
            <button
              type="button"
              onClick={vm.handleOwnerLogout}
              className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
            >
              <LogOut className="h-3 w-3" />
              Salir
            </button>
          </div>
        </div>
      </aside>

      {/* MAIN WORKSPACE VIEWPORT */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[#DCE5F0] bg-white/95 backdrop-blur-md">
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => vm.setMobileNavOpen(true)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCE5F0] bg-white text-[#061B36] lg:hidden"
                aria-label="Abrir menú"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <p className="text-xs text-slate-500">
                  Owner SaaS <span aria-hidden="true">/</span>{' '}
                  <span className="font-semibold text-[#061B36]">{activeOwnerNavLabel}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 font-mono text-[11px] font-bold text-blue-900"
                title={vm.systemVersionNotes || 'Versión publicada del sistema'}
              >
                <Tag className="h-3 w-3 text-blue-700" />
                v{vm.systemVersion}
              </span>
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => void vm.loadOverview()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                title="Actualizar datos"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${vm.loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline whitespace-nowrap">Actualizar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  vm.setAiSettingsTenant(null);
                  vm.setSaasSettingsOpen(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#061B36] px-3.5 text-xs font-bold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
                <span className="hidden sm:inline">Config. SaaS &amp; IA</span>
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6 space-y-6">
          <OwnerKpiStrip
            mrrCents={vm.mrrCents}
            arrCents={vm.arrCents}
            activeTenants={vm.activeTenants}
            tenantsCount={vm.tenants.length}
            trialingCount={vm.trialingCount}
            pastDueCount={vm.pastDueCount}
            totalTables={vm.totalTables}
            totalRevenueCents={vm.totalRevenueCents}
            totalOrders={vm.totalOrders}
            openErrorCount={vm.openErrorCount}
          />

          {vm.errorMsg && (
            <InlineErrorAlert message={vm.errorMsg} onClear={() => vm.setErrorMsg(null)} />
          )}
          {vm.feedbackMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              {vm.feedbackMsg}
            </div>
          )}

          <PendingPlanRequestsBanner
            requests={vm.pendingPlanRequests}
            busyPlanReqId={vm.busyPlanReqId}
            reviewNotesById={vm.reviewNotesById}
            setReviewNotesById={vm.setReviewNotesById}
            onApprove={vm.handleApprovePlanRequest}
            onReject={vm.handleRejectPlanRequest}
          />

          {vm.activeTab === 'telemetry' && (
            <OwnerTelemetrySection
              report={vm.telemetryReport}
              loading={vm.loading}
              onRefresh={() => void vm.loadOverview()}
              onInspectTenantErrors={(tid) => {
                vm.setErrorTenantFilter(String(tid));
                vm.setActiveTab('tenants');
              }}
            />
          )}

          {vm.activeTab === 'plans' && (
            <OwnerPlansTab
              plans={vm.plans}
              planDrafts={vm.planDrafts}
              setPlanDrafts={vm.setPlanDrafts}
              savingPlanId={vm.savingPlanId}
              savingAllPlans={vm.savingAllPlans}
              isPlanDirty={vm.isPlanDirty}
              onResetPlanDraft={vm.handleResetPlanDraft}
              onSavePlanDraft={vm.handleSavePlanDraft}
              onSaveAllDirtyPlans={vm.handleSaveAllDirtyPlans}
            />
          )}

          {vm.activeTab === 'billing' && (
            <OwnerBillingTab
              runningBillingCycle={vm.runningBillingCycle}
              onRunBillingCycle={vm.handleRunBillingCycle}
              planChangeRequests={vm.planChangeRequests}
              subscriptionInvoices={vm.subscriptionInvoices}
              leads={vm.leads}
              onLeadStatusChange={vm.handleLeadStatusChange}
            />
          )}

          {vm.activeTab === 'tenants' && (
            <OwnerTenantsTab
              tenants={vm.tenants}
              filteredTenants={vm.filteredTenants}
              plans={vm.plans}
              systemVersion={vm.systemVersion}
              systemVersionUpdatedAt={vm.systemVersionUpdatedAt}
              upToDateTenantsCount={vm.upToDateTenantsCount}
              versionDraft={vm.versionDraft}
              setVersionDraft={vm.setVersionDraft}
              versionNotesDraft={vm.versionNotesDraft}
              setVersionNotesDraft={vm.setVersionNotesDraft}
              publishingVersion={vm.publishingVersion}
              onPublishSystemVersion={vm.handlePublishSystemVersion}
              name={vm.name}
              setName={vm.setName}
              city={vm.city}
              setCity={vm.setCity}
              plan={vm.plan}
              setPlan={vm.setPlan}
              branchName={vm.branchName}
              setBranchName={vm.setBranchName}
              branchAddress={vm.branchAddress}
              setBranchAddress={vm.setBranchAddress}
              adminEmail={vm.adminEmail}
              setAdminEmail={vm.setAdminEmail}
              adminPassword={vm.adminPassword}
              setAdminPassword={vm.setAdminPassword}
              showAdminPassword={vm.showAdminPassword}
              setShowAdminPassword={vm.setShowAdminPassword}
              onCreateTenant={vm.handleCreateTenant}
              tenantSearch={vm.tenantSearch}
              setTenantSearch={vm.setTenantSearch}
              tenantStatusFilter={vm.tenantStatusFilter}
              setTenantStatusFilter={vm.setTenantStatusFilter}
              tenantPlanFilter={vm.tenantPlanFilter}
              setTenantPlanFilter={vm.setTenantPlanFilter}
              onOpenEditModal={vm.openEditTenantModal}
              onOpenAiSettingsModal={(t) => {
                vm.setAiSettingsTenant({ id: t.id, name: t.name });
                vm.setSaasSettingsOpen(true);
              }}
              onOpenResetModal={vm.openResetTenantModal}
              onOpenDeleteModal={vm.openDeleteTenantModal}
              onToggleTenantStatus={vm.handleToggleTenantStatus}
              editingSubTenantId={vm.editingSubTenantId}
              setEditingSubTenantId={vm.setEditingSubTenantId}
              subPlanCode={vm.subPlanCode}
              setSubPlanCode={vm.setSubPlanCode}
              subStatus={vm.subStatus}
              setSubStatus={vm.setSubStatus}
              subCycle={vm.subCycle}
              setSubCycle={vm.setSubCycle}
              subExtendDays={vm.subExtendDays}
              setSubExtendDays={vm.setSubExtendDays}
              subAutoRenew={vm.subAutoRenew}
              setSubAutoRenew={vm.setSubAutoRenew}
              onSaveTenantSubscription={vm.handleSaveTenantSubscription}
              editingCredsTenantId={vm.editingCredsTenantId}
              setEditingCredsTenantId={vm.setEditingCredsTenantId}
              credEmail={vm.credEmail}
              setCredEmail={vm.setCredEmail}
              credPassword={vm.credPassword}
              setCredPassword={vm.setCredPassword}
              onSaveCredentials={vm.handleSaveCredentials}
              filteredErrors={vm.filteredErrors}
              errorTenantFilter={vm.errorTenantFilter}
              setErrorTenantFilter={vm.setErrorTenantFilter}
              onErrorReportStatus={vm.handleErrorReportStatus}
              auditLogs={vm.auditLogs}
            />
          )}
        </main>
      </div>

      <OwnerSaasSettingsModal
        open={vm.saasSettingsOpen}
        onClose={() => {
          vm.setSaasSettingsOpen(false);
          vm.setAiSettingsTenant(null);
        }}
        initialOwnerToken={vm.ownerToken}
        tenantId={vm.aiSettingsTenant?.id ?? null}
        tenantName={vm.aiSettingsTenant?.name ?? null}
        onSaved={(saved) => {
          vm.setSystemVersion(saved.systemVersion || '1.0.0');
          vm.setSystemVersionNotes(saved.systemVersionNotes || '');
          vm.setSystemVersionUpdatedAt(saved.systemVersionUpdatedAt || null);
        }}
        onTenantAiSaved={() => {
          void vm.loadOverview();
        }}
      />

      <ChangePasswordModal
        isOpen={vm.changePwdOpen}
        onClose={() => vm.setChangePwdOpen(false)}
        authToken={vm.ownerToken}
        userEmail={vm.ownerUser.email}
        endpoint="/api/owner/auth/change-password"
        onTokenRotated={(newToken) => vm.setOwnerToken(newToken)}
      />

      <OwnerTenantModals
        plans={vm.plans}
        editingTenant={vm.editingTenant}
        onCloseEdit={() => vm.setEditingTenant(null)}
        onSubmitEdit={vm.handleSaveEditTenant}
        savingEditTenant={vm.savingEditTenant}
        editName={vm.editName}
        setEditName={vm.setEditName}
        editCity={vm.editCity}
        setEditCity={vm.setEditCity}
        editSlug={vm.editSlug}
        setEditSlug={vm.setEditSlug}
        editBillingEmail={vm.editBillingEmail}
        setEditBillingEmail={vm.setEditBillingEmail}
        editCurrency={vm.editCurrency}
        setEditCurrency={vm.setEditCurrency}
        editPlan={vm.editPlan}
        setEditPlan={vm.setEditPlan}
        editStatus={vm.editStatus}
        setEditStatus={vm.setEditStatus}
        editBranchName={vm.editBranchName}
        setEditBranchName={vm.setEditBranchName}
        editBranchAddress={vm.editBranchAddress}
        setEditBranchAddress={vm.setEditBranchAddress}
        editBranchPhone={vm.editBranchPhone}
        setEditBranchPhone={vm.setEditBranchPhone}
        resettingTenant={vm.resettingTenant}
        onCloseReset={() => vm.setResettingTenant(null)}
        onSubmitReset={vm.handleConfirmResetTenant}
        resetConfirmChecked={vm.resetConfirmChecked}
        setResetConfirmChecked={vm.setResetConfirmChecked}
        resetConfirmText={vm.resetConfirmText}
        setResetConfirmText={vm.setResetConfirmText}
        runningTenantReset={vm.runningTenantReset}
        deletingTenant={vm.deletingTenant}
        onCloseDelete={() => vm.setDeletingTenant(null)}
        onSubmitDelete={vm.handleConfirmDeleteTenant}
        deleteConfirmText={vm.deleteConfirmText}
        setDeleteConfirmText={vm.setDeleteConfirmText}
        runningTenantDelete={vm.runningTenantDelete}
      />
    </div>
  );
}
