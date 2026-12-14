import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useWebSocketRoom } from '../../hooks/useWebSocketRoom.ts';
import {
  formatARS,
  type AuditEntry,
  type AuthUserSummary,
  type BillingCycle,
  type ErrorReportRecord,
  type ErrorReportStatus,
  type OwnerAuthStatus,
  type OwnerTenantsTelemetryReport,
  type PlanChangeRequestRecord,
  type SaasLeadRecord,
  type SaasPlanRecord,
  type SubscriptionInvoiceRecord,
  type SubscriptionStatus,
  type TenantPlan,
  type TenantStatus,
  type TenantWithStats,
} from '../../types.ts';
import {
  clearSavedOwnerAccount,
  loadSavedOwnerAccount,
  saveOwnerAccount,
} from '../../utils/savedLogin.ts';
import { useErrorReporter } from '../ErrorReporterProvider.tsx';
import {
  OwnerUnauthorizedError,
  httpOwnerApi,
  type OwnerApiPort,
} from './ownerApi.ts';

export type OwnerTab = 'tenants' | 'telemetry' | 'plans' | 'billing';

export function useOwnerConsole(options?: { api?: OwnerApiPort }) {
  const api = options?.api || httpOwnerApi;
  const { setReporterContext } = useErrorReporter();

  const [authStatus, setAuthStatus] = useState<OwnerAuthStatus | null>(null);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [ownerUser, setOwnerUser] = useState<AuthUserSummary | null>(null);
  const [ownerHydrating, setOwnerHydrating] = useState(true);
  const [authEmail, setAuthEmail] = useState(() => loadSavedOwnerAccount()?.email || '');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [rememberOwner, setRememberOwner] = useState(() => Boolean(loadSavedOwnerAccount()));
  const [hasSavedOwner, setHasSavedOwner] = useState(() => Boolean(loadSavedOwnerAccount()));
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<OwnerTab>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (
        tabParam === 'tenants' ||
        tabParam === 'telemetry' ||
        tabParam === 'plans' ||
        tabParam === 'billing'
      ) {
        return tabParam;
      }
    }
    return 'tenants';
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [tenants, setTenants] = useState<TenantWithStats[]>([]);
  const [totalOrders, setTotalOrders] = useState(0);
  const [activeTenants, setActiveTenants] = useState(0);
  const [totalTables, setTotalTables] = useState(0);
  const [plans, setPlans] = useState<SaasPlanRecord[]>([]);
  const [planDrafts, setPlanDrafts] = useState<Record<number, SaasPlanRecord>>({});
  const [savingPlanId, setSavingPlanId] = useState<number | null>(null);
  const [savingAllPlans, setSavingAllPlans] = useState(false);
  const [subscriptionInvoices, setSubscriptionInvoices] = useState<SubscriptionInvoiceRecord[]>([]);
  const [planChangeRequests, setPlanChangeRequests] = useState<PlanChangeRequestRecord[]>([]);
  const [reviewNotesById, setReviewNotesById] = useState<Record<number, string>>({});
  const [busyPlanReqId, setBusyPlanReqId] = useState<number | null>(null);
  const [leads, setLeads] = useState<SaasLeadRecord[]>([]);
  const [mrrCents, setMrrCents] = useState(0);
  const [arrCents, setArrCents] = useState(0);
  const [trialingCount, setTrialingCount] = useState(0);
  const [pastDueCount, setPastDueCount] = useState(0);
  const [runningBillingCycle, setRunningBillingCycle] = useState(false);

  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [errorReports, setErrorReports] = useState<ErrorReportRecord[]>([]);
  const [errorTenantFilter, setErrorTenantFilter] = useState<string>('all');
  const [telemetryReport, setTelemetryReport] = useState<OwnerTenantsTelemetryReport | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [saasSettingsOpen, setSaasSettingsOpen] = useState(false);
  const [aiSettingsTenant, setAiSettingsTenant] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  // System Version Management
  const [systemVersion, setSystemVersion] = useState('1.0.0');
  const [systemVersionNotes, setSystemVersionNotes] = useState('');
  const [systemVersionUpdatedAt, setSystemVersionUpdatedAt] = useState<string | null>(null);
  const [versionDraft, setVersionDraft] = useState('1.0.0');
  const [versionNotesDraft, setVersionNotesDraft] = useState('');
  const [publishingVersion, setPublishingVersion] = useState(false);

  // Create Tenant Form
  const [name, setName] = useState('');
  const [city, setCity] = useState('Buenos Aires');
  const [plan, setPlan] = useState<TenantPlan>('Pro');
  const [branchName, setBranchName] = useState('Casa Central');
  const [branchAddress, setBranchAddress] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Tenants Search & Filter + CRUD Modals (Edit, Reset/Clean, Delete)
  const [tenantSearch, setTenantSearch] = useState('');
  const [tenantStatusFilter, setTenantStatusFilter] = useState<'all' | TenantStatus>('all');
  const [tenantPlanFilter, setTenantPlanFilter] = useState<string>('all');

  const [editingTenant, setEditingTenant] = useState<TenantWithStats | null>(null);
  const [editName, setEditName] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editSlug, setEditSlug] = useState('');
  const [editCurrency, setEditCurrency] = useState('ARS');
  const [editBillingEmail, setEditBillingEmail] = useState('');
  const [editPlan, setEditPlan] = useState<TenantPlan>('Pro');
  const [editStatus, setEditStatus] = useState<TenantStatus>('active');
  const [editBranchName, setEditBranchName] = useState('');
  const [editBranchAddress, setEditBranchAddress] = useState('');
  const [editBranchPhone, setEditBranchPhone] = useState('');
  const [savingEditTenant, setSavingEditTenant] = useState(false);

  const [resettingTenant, setResettingTenant] = useState<TenantWithStats | null>(null);
  const [resetConfirmChecked, setResetConfirmChecked] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [runningTenantReset, setRunningTenantReset] = useState(false);

  const [deletingTenant, setDeletingTenant] = useState<TenantWithStats | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [runningTenantDelete, setRunningTenantDelete] = useState(false);

  // Credential assignment & subscription inline editors
  const [editingCredsTenantId, setEditingCredsTenantId] = useState<number | null>(null);
  const [credEmail, setCredEmail] = useState('');
  const [credPassword, setCredPassword] = useState('');

  const [editingSubTenantId, setEditingSubTenantId] = useState<number | null>(null);
  const [subPlanCode, setSubPlanCode] = useState('Pro');
  const [subStatus, setSubStatus] = useState<SubscriptionStatus>('active');
  const [subCycle, setSubCycle] = useState<BillingCycle>('monthly');
  const [subExtendDays, setSubExtendDays] = useState('0');
  const [subAutoRenew, setSubAutoRenew] = useState(true);

  useEffect(() => {
    setReporterContext({
      sourceApp: 'owner',
      tenantId: null,
      tenantName: 'Owner SaaS Global',
      authToken: ownerToken,
      qrSessionId: null,
    });
  }, [ownerToken, setReporterContext]);

  const checkOwnerAuthStatus = useCallback(async () => {
    const status = await api.getAuthStatus();
    setAuthStatus(status);
  }, [api]);

  useEffect(() => {
    void checkOwnerAuthStatus();
  }, [checkOwnerAuthStatus]);

  useEffect(() => {
    let active = true;
    api
      .fetchSession()
      .then((data) => {
        if (!active || !data) return;
        setOwnerToken(data.token);
        setOwnerUser(data.user);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setOwnerHydrating(false);
      });
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => {
    if (typeof window === 'undefined' || !ownerToken) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab') !== activeTab) {
      url.searchParams.set('tab', activeTab);
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [activeTab, ownerToken]);

  const handleOwnerLogout = useCallback(() => {
    const tokenToRevoke = ownerToken;
    setOwnerToken(null);
    setOwnerUser(null);
    setOwnerHydrating(false);
    void api.logout(tokenToRevoke);
  }, [api, ownerToken]);

  const loadOverview = useCallback(async () => {
    if (!ownerToken) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ovData, reportsData, telData] = await Promise.all([
        api.getOverview(ownerToken),
        api.listErrorReports(ownerToken),
        api.getTelemetry(ownerToken),
      ]);

      setTenants(ovData.tenants || []);
      setTotalOrders(ovData.totalOrders || 0);
      setActiveTenants(ovData.activeTenants || 0);
      setTotalTables(ovData.totalTables || 0);
      setAuditLogs(ovData.auditLogs || []);

      const loadedPlans: SaasPlanRecord[] = ovData.plans || [];
      setPlans((prevPlans) => {
        setPlanDrafts((prevDrafts) => {
          const nextDrafts: Record<number, SaasPlanRecord> = {};
          const prevById = new Map(prevPlans.map((pp) => [pp.id, pp]));
          for (const p of loadedPlans) {
            const existingDraft = prevDrafts[p.id];
            const prevSaved = prevById.get(p.id);
            const wasDirty =
              existingDraft &&
              prevSaved &&
              JSON.stringify(existingDraft) !== JSON.stringify(prevSaved);
            nextDrafts[p.id] = wasDirty
              ? existingDraft
              : {
                  ...p,
                  limitsJson: { ...p.limitsJson },
                  featuresJson: { ...p.featuresJson },
                };
          }
          return nextDrafts;
        });
        return loadedPlans;
      });
      setSubscriptionInvoices(ovData.subscriptionInvoices || []);
      setPlanChangeRequests(ovData.planChangeRequests || []);
      setLeads(ovData.leads || []);
      setMrrCents(ovData.mrrCents || 0);
      setArrCents(ovData.arrCents || 0);
      setTrialingCount(ovData.trialingCount || 0);
      setPastDueCount(ovData.pastDueCount || 0);
      if (ovData.systemVersion) {
        const nextVer = String(ovData.systemVersion);
        const nextNotes = String(ovData.systemVersionNotes || '');
        setSystemVersion((prevVer) => {
          setVersionDraft((curDraft) => (curDraft === prevVer || !curDraft ? nextVer : curDraft));
          return nextVer;
        });
        setSystemVersionNotes((prevNotes) => {
          setVersionNotesDraft((curNotes) =>
            curNotes === prevNotes || !curNotes ? nextNotes : curNotes,
          );
          return nextNotes;
        });
        setSystemVersionUpdatedAt(ovData.systemVersionUpdatedAt || null);
      }

      setErrorReports(reportsData);
      if (telData) {
        setTelemetryReport(telData);
      }
    } catch (err) {
      if (err instanceof OwnerUnauthorizedError) {
        handleOwnerLogout();
      }
      setErrorMsg(err instanceof Error ? err.message : 'Error cargando datos globales.');
    } finally {
      setLoading(false);
    }
  }, [api, ownerToken, handleOwnerLogout]);

  useEffect(() => {
    if (ownerToken) {
      void loadOverview();
    }
  }, [ownerToken, loadOverview]);

  useWebSocketRoom({
    mode: 'staff',
    scope: 'owner',
    authToken: ownerToken,
    onEvent: (event, payload) => {
      if (event === 'ws:ready') {
        if ((payload as { reconnected?: boolean } | null)?.reconnected) {
          void loadOverview();
        }
        return;
      }
      if (event === 'error_report:created' && payload) {
        const rep = payload as ErrorReportRecord;
        setErrorReports((prev) =>
          prev.some((r) => r.id === rep.id) ? prev : [rep, ...prev],
        );
        return;
      }
      if (event === 'error_report:updated' && payload) {
        const rep = payload as ErrorReportRecord;
        setErrorReports((prev) => prev.map((r) => (r.id === rep.id ? rep : r)));
        return;
      }
      if (event === 'plan_change_request:created' && payload) {
        const reqItem = payload as PlanChangeRequestRecord;
        setPlanChangeRequests((prev) =>
          prev.some((r) => r.id === reqItem.id)
            ? prev.map((r) => (r.id === reqItem.id ? reqItem : r))
            : [reqItem, ...prev],
        );
        return;
      }
      if (event === 'plan_change_request:updated' && payload) {
        const reqItem = payload as PlanChangeRequestRecord;
        setPlanChangeRequests((prev) => prev.map((r) => (r.id === reqItem.id ? reqItem : r)));
        void loadOverview();
        return;
      }
      if (event === 'plan:updated' && payload) {
        const updatedPlan = payload as SaasPlanRecord;
        setPlans((prev) => prev.map((p) => (p.id === updatedPlan.id ? updatedPlan : p)));
        return;
      }
      if (event === 'saas:version_updated' && payload) {
        const info = payload as {
          systemVersion?: string;
          systemVersionNotes?: string;
          systemVersionUpdatedAt?: string;
        };
        if (info.systemVersion) setSystemVersion(info.systemVersion);
        if (info.systemVersionNotes !== undefined) setSystemVersionNotes(info.systemVersionNotes);
        if (info.systemVersionUpdatedAt) setSystemVersionUpdatedAt(info.systemVersionUpdatedAt);
        return;
      }
      void loadOverview();
    },
  });

  const handleOwnerAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const isSetup = Boolean(authStatus && !authStatus.configured);
    if (isSetup && authPassword !== authConfirmPassword) {
      setAuthError('Las contraseñas no coinciden.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const data = await api.authenticate(isSetup, {
        email: authEmail.trim(),
        password: authPassword,
      });
      setOwnerToken(data.token);
      setOwnerUser(data.user);
      setOwnerHydrating(false);
      if (rememberOwner) {
        saveOwnerAccount(authEmail.trim());
        setHasSavedOwner(true);
      } else {
        clearSavedOwnerAccount();
        setHasSavedOwner(false);
      }
      setAuthPassword('');
      setAuthConfirmPassword('');
      if (isSetup) {
        setAuthStatus({ configured: true, envControlled: false });
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Error de autenticación Owner.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleForgetSavedOwner = () => {
    clearSavedOwnerAccount();
    setHasSavedOwner(false);
    setRememberOwner(false);
    setAuthEmail('');
    setAuthPassword('');
  };

  const handleCreateTenant = async (e: FormEvent) => {
    e.preventDefault();
    if (!ownerToken) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    if (adminPassword.length < 6) {
      setErrorMsg(
        `La contraseña inicial debe tener al menos 6 caracteres (ingresaste ${adminPassword.length}).`,
      );
      return;
    }
    try {
      const data = await api.createTenant(ownerToken, {
        name: name.trim(),
        city: city.trim(),
        plan,
        branchName: branchName.trim(),
        branchAddress: branchAddress.trim() || undefined,
        adminEmail: adminEmail.trim(),
        adminPassword,
      });
      const usedEmail = adminEmail.trim();
      setName('');
      setBranchAddress('');
      setAdminEmail('');
      setAdminPassword('');
      setFeedbackMsg(
        `Restaurante "${data.tenant.name}" creado correctamente. Ya podés ingresar en /admin o /waiter con "${usedEmail}".`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creando restaurante.');
    }
  };

  const openEditTenantModal = (t: TenantWithStats) => {
    setErrorMsg(null);
    setEditingTenant(t);
    setEditName(t.name);
    setEditCity(t.city);
    setEditSlug(t.slug);
    setEditCurrency(t.currency || 'ARS');
    setEditBillingEmail(t.billingEmail || t.adminEmail || '');
    setEditPlan(t.plan);
    setEditStatus(t.status);
    setEditBranchName(t.primaryBranchName || 'Casa Central');
    setEditBranchAddress(t.primaryBranchAddress || t.city);
    setEditBranchPhone(t.primaryBranchPhone || '');
  };

  const handleSaveEditTenant = async (e: FormEvent) => {
    e.preventDefault();
    if (!ownerToken || !editingTenant || savingEditTenant) return;
    setSavingEditTenant(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const data = await api.updateTenant(ownerToken, editingTenant.id, {
        name: editName.trim(),
        city: editCity.trim(),
        slug: editSlug.trim(),
        currency: editCurrency.trim(),
        billingEmail: editBillingEmail.trim(),
        plan: editPlan,
        status: editStatus,
        branchName: editBranchName.trim(),
        branchAddress: editBranchAddress.trim(),
        branchPhone: editBranchPhone.trim(),
      });
      setFeedbackMsg(`Datos básicos de "${data.tenant.name}" actualizados correctamente.`);
      setEditingTenant(null);
      await loadOverview();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error actualizando datos del restaurante.',
      );
    } finally {
      setSavingEditTenant(false);
    }
  };

  const openResetTenantModal = (t: TenantWithStats) => {
    setErrorMsg(null);
    setResettingTenant(t);
    setResetConfirmChecked(false);
    setResetConfirmText('');
  };

  const handleConfirmResetTenant = async (e: FormEvent) => {
    e.preventDefault();
    if (!ownerToken || !resettingTenant || runningTenantReset) return;
    if (!resetConfirmChecked || resetConfirmText.trim().toUpperCase() !== 'LIMPIAR') {
      setErrorMsg('Marcá la casilla y escribí LIMPIAR para confirmar el reestablecimiento.');
      return;
    }
    setRunningTenantReset(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const data = await api.resetTenant(ownerToken, resettingTenant.id);
      const c = data.deletedCounts || {};
      setFeedbackMsg(
        `Base de "${data.tenant.name}" reestablecida a cero: ${c.products ?? 0} platos, ${c.categories ?? 0} categorías, ${c.tables ?? 0} mesas, ${c.orders ?? 0} pedidos y ${c.staffRemoved ?? 0} usuarios de staff eliminados. Se mantuvieron los datos básicos y el acceso admin principal.`,
      );
      setResettingTenant(null);
      setResetConfirmChecked(false);
      setResetConfirmText('');
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error limpiando la base del restaurante.');
    } finally {
      setRunningTenantReset(false);
    }
  };

  const openDeleteTenantModal = (t: TenantWithStats) => {
    setErrorMsg(null);
    setDeletingTenant(t);
    setDeleteConfirmText('');
  };

  const handleConfirmDeleteTenant = async (e: FormEvent) => {
    e.preventDefault();
    if (!ownerToken || !deletingTenant || runningTenantDelete) return;
    const expected = deletingTenant.name.trim().toLowerCase();
    const typed = deleteConfirmText.trim().toLowerCase();
    if (typed !== expected && typed !== 'eliminar') {
      setErrorMsg(`Escribí "${deletingTenant.name}" o ELIMINAR para confirmar.`);
      return;
    }
    setRunningTenantDelete(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const data = await api.deleteTenant(ownerToken, deletingTenant.id);
      if (editingCredsTenantId === deletingTenant.id) setEditingCredsTenantId(null);
      if (editingSubTenantId === deletingTenant.id) setEditingSubTenantId(null);
      setFeedbackMsg(`Restaurante "${data.deletedTenantName}" eliminado permanentemente.`);
      setDeletingTenant(null);
      setDeleteConfirmText('');
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error eliminando restaurante.');
    } finally {
      setRunningTenantDelete(false);
    }
  };

  const handleToggleTenantStatus = async (tenantId: number, status: TenantStatus) => {
    if (!ownerToken) return;
    setErrorMsg(null);
    try {
      await api.toggleTenantStatus(ownerToken, tenantId, status);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error cambiando estado.');
    }
  };

  const handleSaveCredentials = async (e: FormEvent, tenantId: number) => {
    e.preventDefault();
    if (!ownerToken) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const data = await api.saveTenantCredentials(ownerToken, tenantId, {
        email: credEmail.trim(),
        password: credPassword,
      });
      setEditingCredsTenantId(null);
      setCredEmail('');
      setCredPassword('');
      setFeedbackMsg(`Credenciales actualizadas correctamente para ${data.membership.email}.`);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando credenciales.');
    }
  };

  const handleErrorReportStatus = async (reportId: number, status: ErrorReportStatus) => {
    if (!ownerToken) return;
    setErrorMsg(null);
    try {
      const data = await api.updateErrorReportStatus(ownerToken, reportId, status);
      setErrorReports((prev) => prev.map((r) => (r.id === reportId ? data.report : r)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando estado de reporte.');
    }
  };

  const handleSaveTenantSubscription = async (e: FormEvent, tenantId: number) => {
    e.preventDefault();
    if (!ownerToken) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const data = await api.updateTenantSubscription(ownerToken, tenantId, {
        plan: subPlanCode,
        subscriptionStatus: subStatus,
        billingCycle: subCycle,
        extendDays: Number(subExtendDays) || 0,
        autoRenew: subAutoRenew,
      });
      setEditingSubTenantId(null);
      setSubExtendDays('0');
      setFeedbackMsg(
        `Suscripción de "${data.tenant.name}" actualizada a ${data.tenant.plan} (${data.tenant.subscriptionStatus}).`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando suscripción.');
    }
  };

  const isPlanDirty = (saved: SaasPlanRecord, draft?: SaasPlanRecord): boolean => {
    if (!draft) return false;
    return JSON.stringify(saved) !== JSON.stringify(draft);
  };

  const handleSavePlanDraft = async (planId: number) => {
    if (!ownerToken) return;
    const draft = planDrafts[planId];
    if (!draft) return;
    setSavingPlanId(planId);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const data = await api.updatePlan(ownerToken, draft);
      const savedPlan = data.plan;
      setPlans((prev) => prev.map((p) => (p.id === savedPlan.id ? savedPlan : p)));
      setPlanDrafts((prev) => ({
        ...prev,
        [savedPlan.id]: {
          ...savedPlan,
          limitsJson: { ...savedPlan.limitsJson },
          featuresJson: { ...savedPlan.featuresJson },
        },
      }));
      setFeedbackMsg(
        `Plan "${savedPlan.name}" actualizado (${formatARS(savedPlan.monthlyPriceCents)}/mes) y sincronizado en tiempo real con la web comercial y restaurantes.`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando plan.');
    } finally {
      setSavingPlanId(null);
    }
  };

  const handleResetPlanDraft = (planId: number) => {
    const saved = plans.find((p) => p.id === planId);
    if (!saved) return;
    setPlanDrafts((prev) => ({
      ...prev,
      [planId]: {
        ...saved,
        limitsJson: { ...saved.limitsJson },
        featuresJson: { ...saved.featuresJson },
      },
    }));
  };

  const handleSaveAllDirtyPlans = async () => {
    if (!ownerToken) return;
    const dirtyPlans = plans.filter((pl) => isPlanDirty(pl, planDrafts[pl.id]));
    if (dirtyPlans.length === 0) return;
    setSavingAllPlans(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const updatedPlans: SaasPlanRecord[] = [];
      for (const pl of dirtyPlans) {
        const draft = planDrafts[pl.id];
        if (!draft) continue;
        const data = await api.updatePlan(ownerToken, draft);
        updatedPlans.push(data.plan);
      }
      setPlans((prev) => prev.map((p) => updatedPlans.find((u) => u.id === p.id) || p));
      setPlanDrafts((prev) => {
        const next = { ...prev };
        for (const u of updatedPlans) {
          next[u.id] = {
            ...u,
            limitsJson: { ...u.limitsJson },
            featuresJson: { ...u.featuresJson },
          };
        }
        return next;
      });
      setFeedbackMsg(
        `Se guardaron ${updatedPlans.length} ${updatedPlans.length === 1 ? 'plan' : 'planes'} y los nuevos precios ya están activos en /saas y /admin.`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando los planes.');
    } finally {
      setSavingAllPlans(false);
    }
  };

  const handleRunBillingCycle = async () => {
    if (!ownerToken) return;
    setRunningBillingCycle(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const data = await api.runBillingCycle(ownerToken);
      const s = data.summary;
      setFeedbackMsg(
        `Ciclo ejecutado: ${s.convertedTrials} trials convertidos, ${s.renewedSubscriptions} renovados, ${s.markedPastDue} en mora, ${s.cancelledSubscriptions} cancelados.`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error ejecutando ciclo de cobros.');
    } finally {
      setRunningBillingCycle(false);
    }
  };

  const handleLeadStatusChange = async (
    leadId: number,
    status: 'new' | 'contacted' | 'converted',
  ) => {
    if (!ownerToken) return;
    setErrorMsg(null);
    try {
      const data = await api.updateLeadStatus(ownerToken, leadId, status);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? data.lead : l)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando lead.');
    }
  };

  const handleApprovePlanRequest = async (requestId: number) => {
    if (!ownerToken) return;
    setBusyPlanReqId(requestId);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const data = await api.approvePlanRequest(
        ownerToken,
        requestId,
        reviewNotesById[requestId] || '',
      );
      setFeedbackMsg(
        `Cambio de plan confirmado: "${data.tenant.name}" ahora opera con Plan ${data.tenant.plan}.`,
      );
      setReviewNotesById((prev) => {
        const next = { ...prev };
        delete next[requestId];
        return next;
      });
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error confirmando cambio de plan.');
    } finally {
      setBusyPlanReqId(null);
    }
  };

  const handleRejectPlanRequest = async (requestId: number) => {
    if (!ownerToken) return;
    setBusyPlanReqId(requestId);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await api.rejectPlanRequest(ownerToken, requestId, reviewNotesById[requestId] || '');
      setFeedbackMsg(`Solicitud #${requestId} rechazada. El restaurante mantiene su plan actual.`);
      setReviewNotesById((prev) => {
        const next = { ...prev };
        delete next[requestId];
        return next;
      });
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error rechazando solicitud.');
    } finally {
      setBusyPlanReqId(null);
    }
  };

  const handlePublishSystemVersion = async (e: FormEvent) => {
    e.preventDefault();
    if (!ownerToken || !versionDraft.trim() || publishingVersion) return;
    setPublishingVersion(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const data = await api.publishSystemVersion(ownerToken, {
        systemVersion: versionDraft.trim(),
        systemVersionNotes: versionNotesDraft.trim(),
      });
      setSystemVersion(data.systemVersion);
      setSystemVersionNotes(data.systemVersionNotes || '');
      setSystemVersionUpdatedAt(data.systemVersionUpdatedAt || new Date().toISOString());
      setVersionDraft(data.systemVersion);
      setVersionNotesDraft(data.systemVersionNotes || '');
      setFeedbackMsg(
        `Versión v${data.systemVersion} publicada. Los restaurantes con versiones anteriores verán el aviso para actualizar.`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error publicando nueva versión.');
    } finally {
      setPublishingVersion(false);
    }
  };

  const totalRevenueCents = tenants.reduce((acc, t) => acc + t.revenueCents, 0);
  const upToDateTenantsCount = tenants.filter(
    (t) => (t.appVersion || '1.0.0') === systemVersion,
  ).length;
  const filteredErrors = errorReports.filter((r) =>
    errorTenantFilter === 'all' ? true : String(r.tenantId || 'global') === errorTenantFilter,
  );
  const tenantSearchNormalized = tenantSearch.trim().toLowerCase();
  const filteredTenants = tenants.filter((t) => {
    if (tenantStatusFilter !== 'all' && t.status !== tenantStatusFilter) return false;
    if (tenantPlanFilter !== 'all' && t.plan !== tenantPlanFilter) return false;
    if (!tenantSearchNormalized) return true;
    return (
      t.name.toLowerCase().includes(tenantSearchNormalized) ||
      t.city.toLowerCase().includes(tenantSearchNormalized) ||
      t.slug.toLowerCase().includes(tenantSearchNormalized) ||
      (t.adminEmail || '').toLowerCase().includes(tenantSearchNormalized) ||
      (t.billingEmail || '').toLowerCase().includes(tenantSearchNormalized) ||
      String(t.id) === tenantSearchNormalized
    );
  });
  const openErrorCount = errorReports.filter((r) => r.status !== 'resolved').length;
  const newLeadsCount = leads.filter((l) => l.status === 'new').length;
  const pendingPlanRequests = planChangeRequests.filter((r) => r.status === 'pending');

  return {
    // Auth
    authStatus,
    ownerToken,
    ownerUser,
    ownerHydrating,
    authEmail,
    setAuthEmail,
    authPassword,
    setAuthPassword,
    authConfirmPassword,
    setAuthConfirmPassword,
    showAuthPassword,
    setShowAuthPassword,
    rememberOwner,
    setRememberOwner,
    hasSavedOwner,
    authSubmitting,
    authError,
    setAuthError,
    handleOwnerAuthSubmit,
    handleForgetSavedOwner,
    handleOwnerLogout,
    setOwnerToken,
    // Navigation & modals
    activeTab,
    setActiveTab,
    mobileNavOpen,
    setMobileNavOpen,
    saasSettingsOpen,
    setSaasSettingsOpen,
    aiSettingsTenant,
    setAiSettingsTenant,
    changePwdOpen,
    setChangePwdOpen,
    // Global metrics & status
    tenants,
    filteredTenants,
    totalOrders,
    activeTenants,
    totalTables,
    totalRevenueCents,
    upToDateTenantsCount,
    plans,
    planDrafts,
    setPlanDrafts,
    savingPlanId,
    savingAllPlans,
    subscriptionInvoices,
    planChangeRequests,
    pendingPlanRequests,
    reviewNotesById,
    setReviewNotesById,
    busyPlanReqId,
    leads,
    newLeadsCount,
    mrrCents,
    arrCents,
    trialingCount,
    pastDueCount,
    runningBillingCycle,
    auditLogs,
    filteredErrors,
    openErrorCount,
    errorTenantFilter,
    setErrorTenantFilter,
    telemetryReport,
    loading,
    errorMsg,
    setErrorMsg,
    feedbackMsg,
    loadOverview,
    // Version
    systemVersion,
    setSystemVersion,
    systemVersionNotes,
    setSystemVersionNotes,
    systemVersionUpdatedAt,
    setSystemVersionUpdatedAt,
    versionDraft,
    setVersionDraft,
    versionNotesDraft,
    setVersionNotesDraft,
    publishingVersion,
    handlePublishSystemVersion,
    // Tenant create form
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
    handleCreateTenant,
    // Filters & tenant modals
    tenantSearch,
    setTenantSearch,
    tenantStatusFilter,
    setTenantStatusFilter,
    tenantPlanFilter,
    setTenantPlanFilter,
    editingTenant,
    setEditingTenant,
    openEditTenantModal,
    handleSaveEditTenant,
    editName,
    setEditName,
    editCity,
    setEditCity,
    editSlug,
    setEditSlug,
    editCurrency,
    setEditCurrency,
    editBillingEmail,
    setEditBillingEmail,
    editPlan,
    setEditPlan,
    editStatus,
    setEditStatus,
    editBranchName,
    setEditBranchName,
    editBranchAddress,
    setEditBranchAddress,
    editBranchPhone,
    setEditBranchPhone,
    savingEditTenant,
    resettingTenant,
    setResettingTenant,
    openResetTenantModal,
    handleConfirmResetTenant,
    resetConfirmChecked,
    setResetConfirmChecked,
    resetConfirmText,
    setResetConfirmText,
    runningTenantReset,
    deletingTenant,
    setDeletingTenant,
    openDeleteTenantModal,
    handleConfirmDeleteTenant,
    deleteConfirmText,
    setDeleteConfirmText,
    runningTenantDelete,
    handleToggleTenantStatus,
    // Inline editors
    editingCredsTenantId,
    setEditingCredsTenantId,
    credEmail,
    setCredEmail,
    credPassword,
    setCredPassword,
    handleSaveCredentials,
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
    handleSaveTenantSubscription,
    // Handlers
    handleErrorReportStatus,
    isPlanDirty,
    handleSavePlanDraft,
    handleResetPlanDraft,
    handleSaveAllDirtyPlans,
    handleRunBillingCycle,
    handleLeadStatusChange,
    handleApprovePlanRequest,
    handleRejectPlanRequest,
  };
}
