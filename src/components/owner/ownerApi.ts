import type {
  AuditEntry,
  AuthUserSummary,
  BillingCycle,
  ErrorReportRecord,
  ErrorReportStatus,
  OwnerAuthStatus,
  OwnerTenantsTelemetryReport,
  PlanChangeRequestRecord,
  SaasLeadRecord,
  SaasPlanRecord,
  SubscriptionInvoiceRecord,
  SubscriptionStatus,
  TenantPlan,
  TenantStatus,
  TenantWithStats,
} from '../../types.ts';

export class OwnerUnauthorizedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OwnerUnauthorizedError';
  }
}

export interface OwnerOverviewPayload {
  tenants: TenantWithStats[];
  totalOrders: number;
  activeTenants: number;
  totalTables: number;
  auditLogs: AuditEntry[];
  plans: SaasPlanRecord[];
  subscriptionInvoices: SubscriptionInvoiceRecord[];
  planChangeRequests: PlanChangeRequestRecord[];
  leads: SaasLeadRecord[];
  mrrCents: number;
  arrCents: number;
  trialingCount: number;
  pastDueCount: number;
  systemVersion?: string;
  systemVersionNotes?: string;
  systemVersionUpdatedAt?: string | null;
}

export interface OwnerCreateTenantInput {
  name: string;
  city: string;
  plan: TenantPlan;
  branchName: string;
  branchAddress?: string;
  adminEmail: string;
  adminPassword: string;
}

export interface OwnerUpdateTenantInput {
  name: string;
  city: string;
  slug: string;
  currency: string;
  billingEmail: string;
  plan: TenantPlan;
  status: TenantStatus;
  branchName: string;
  branchAddress: string;
  branchPhone: string;
}

export interface OwnerResetTenantResult {
  tenant: TenantWithStats;
  deletedCounts?: {
    products?: number;
    categories?: number;
    tables?: number;
    orders?: number;
    staffRemoved?: number;
  };
}

export interface OwnerUpdateSubscriptionInput {
  plan: string;
  subscriptionStatus: SubscriptionStatus;
  billingCycle: BillingCycle;
  extendDays: number;
  autoRenew: boolean;
}

export interface OwnerApiPort {
  getAuthStatus(): Promise<OwnerAuthStatus>;
  fetchSession(): Promise<{ token: string; user: AuthUserSummary } | null>;
  authenticate(
    isSetup: boolean,
    credentials: { email: string; password: string },
  ): Promise<{ token: string; user: AuthUserSummary }>;
  logout(token?: string | null): Promise<void>;
  getOverview(token: string): Promise<OwnerOverviewPayload>;
  listErrorReports(token: string): Promise<ErrorReportRecord[]>;
  getTelemetry(token: string): Promise<OwnerTenantsTelemetryReport | null>;
  createTenant(token: string, input: OwnerCreateTenantInput): Promise<{ tenant: TenantWithStats }>;
  updateTenant(
    token: string,
    tenantId: number,
    input: OwnerUpdateTenantInput,
  ): Promise<{ tenant: TenantWithStats }>;
  resetTenant(token: string, tenantId: number): Promise<OwnerResetTenantResult>;
  deleteTenant(token: string, tenantId: number): Promise<{ deletedTenantName: string }>;
  toggleTenantStatus(token: string, tenantId: number, status: TenantStatus): Promise<void>;
  saveTenantCredentials(
    token: string,
    tenantId: number,
    input: { email: string; password: string },
  ): Promise<{ membership: { email: string } }>;
  updateErrorReportStatus(
    token: string,
    reportId: number,
    status: ErrorReportStatus,
  ): Promise<{ report: ErrorReportRecord }>;
  updateTenantSubscription(
    token: string,
    tenantId: number,
    input: OwnerUpdateSubscriptionInput,
  ): Promise<{ tenant: TenantWithStats }>;
  updatePlan(token: string, draft: SaasPlanRecord): Promise<{ plan: SaasPlanRecord }>;
  runBillingCycle(token: string): Promise<{
    summary: {
      convertedTrials: number;
      renewedSubscriptions: number;
      markedPastDue: number;
      cancelledSubscriptions: number;
    };
  }>;
  updateLeadStatus(
    token: string,
    leadId: number,
    status: 'new' | 'contacted' | 'converted',
  ): Promise<{ lead: SaasLeadRecord }>;
  approvePlanRequest(
    token: string,
    requestId: number,
    reviewNotes: string,
  ): Promise<{ tenant: TenantWithStats }>;
  rejectPlanRequest(token: string, requestId: number, reviewNotes: string): Promise<void>;
  publishSystemVersion(
    token: string,
    input: { systemVersion: string; systemVersionNotes: string },
  ): Promise<{
    systemVersion: string;
    systemVersionNotes: string;
    systemVersionUpdatedAt?: string;
  }>;
}

function buildAuthHeaders(token: string, includeJson = true): HeadersInit {
  return includeJson
    ? {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      }
    : {
        Authorization: `Bearer ${token}`,
      };
}

async function parseJsonOrThrow<T>(
  res: Response,
  fallbackError: string,
  throwUnauthorized = false,
): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (throwUnauthorized && res.status === 401) {
    throw new OwnerUnauthorizedError(data.error || 'Sesión de Owner expirada.');
  }
  if (!res.ok) {
    throw new Error(data.error || fallbackError);
  }
  return data;
}

export const httpOwnerApi: OwnerApiPort = {
  async getAuthStatus() {
    try {
      const res = await fetch('/api/owner/auth/status');
      const data = (await res.json()) as OwnerAuthStatus;
      if (res.ok) return data;
    } catch {
      // Fallback below
    }
    return { configured: true, envControlled: false };
  },

  async fetchSession() {
    const res = await fetch('/api/owner/auth/me', { credentials: 'same-origin' });
    if (!res.ok) return null;
    const data = (await res.json()) as { token?: string; user?: AuthUserSummary };
    if (!data?.token || !data?.user) return null;
    return { token: data.token, user: data.user };
  },

  async authenticate(isSetup, credentials) {
    const endpoint = isSetup ? '/api/owner/auth/setup' : '/api/owner/auth/login';
    const res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials),
    });
    return parseJsonOrThrow<{ token: string; user: AuthUserSummary }>(
      res,
      'No se pudo iniciar sesión como Owner.',
    );
  },

  async logout(token?: string | null) {
    await fetch('/api/owner/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'SIBERICA',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }).catch(() => {});
  },

  async getOverview(token) {
    const res = await fetch('/api/owner/overview', {
      headers: buildAuthHeaders(token, false),
    });
    return parseJsonOrThrow<OwnerOverviewPayload>(res, 'Error cargando consola global.', true);
  },

  async listErrorReports(token) {
    const res = await fetch('/api/owner/errors', {
      headers: buildAuthHeaders(token, false),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { reports?: ErrorReportRecord[] };
    return data.reports || [];
  },

  async getTelemetry(token) {
    const res = await fetch('/api/owner/tenants/telemetry', {
      headers: buildAuthHeaders(token, false),
    });
    if (!res.ok) return null;
    return (await res.json()) as OwnerTenantsTelemetryReport;
  },

  async createTenant(token, input) {
    const res = await fetch('/api/owner/tenants', {
      method: 'POST',
      headers: buildAuthHeaders(token),
      body: JSON.stringify(input),
    });
    return parseJsonOrThrow<{ tenant: TenantWithStats }>(res, 'No se pudo crear el restaurante.');
  },

  async updateTenant(token, tenantId, input) {
    const res = await fetch(`/api/owner/tenants/${tenantId}`, {
      method: 'PATCH',
      headers: buildAuthHeaders(token),
      body: JSON.stringify(input),
    });
    return parseJsonOrThrow<{ tenant: TenantWithStats }>(
      res,
      'No se pudieron guardar los datos del restaurante.',
    );
  },

  async resetTenant(token, tenantId) {
    const res = await fetch(`/api/owner/tenants/${tenantId}/reset`, {
      method: 'POST',
      headers: buildAuthHeaders(token),
    });
    return parseJsonOrThrow<OwnerResetTenantResult>(
      res,
      'No se pudo limpiar la base del restaurante.',
    );
  },

  async deleteTenant(token, tenantId) {
    const res = await fetch(`/api/owner/tenants/${tenantId}`, {
      method: 'DELETE',
      headers: buildAuthHeaders(token),
    });
    return parseJsonOrThrow<{ deletedTenantName: string }>(
      res,
      'No se pudo eliminar el restaurante.',
    );
  },

  async toggleTenantStatus(token, tenantId, status) {
    const res = await fetch(`/api/owner/tenants/${tenantId}/status`, {
      method: 'PATCH',
      headers: buildAuthHeaders(token),
      body: JSON.stringify({ status }),
    });
    await parseJsonOrThrow<unknown>(res, 'Error cambiando estado.');
  },

  async saveTenantCredentials(token, tenantId, input) {
    const res = await fetch(`/api/owner/tenants/${tenantId}/credentials`, {
      method: 'POST',
      headers: buildAuthHeaders(token),
      body: JSON.stringify(input),
    });
    return parseJsonOrThrow<{ membership: { email: string } }>(
      res,
      'No se pudieron guardar las credenciales.',
    );
  },

  async updateErrorReportStatus(token, reportId, status) {
    const res = await fetch(`/api/owner/errors/${reportId}/status`, {
      method: 'PATCH',
      headers: buildAuthHeaders(token),
      body: JSON.stringify({ status }),
    });
    return parseJsonOrThrow<{ report: ErrorReportRecord }>(res, 'Error actualizando reporte.');
  },

  async updateTenantSubscription(token, tenantId, input) {
    const res = await fetch(`/api/owner/tenants/${tenantId}/subscription`, {
      method: 'PATCH',
      headers: buildAuthHeaders(token),
      body: JSON.stringify(input),
    });
    return parseJsonOrThrow<{ tenant: TenantWithStats }>(
      res,
      'No se pudo actualizar la suscripción.',
    );
  },

  async updatePlan(token, draft) {
    const res = await fetch(`/api/owner/plans/${draft.id}`, {
      method: 'PUT',
      headers: buildAuthHeaders(token),
      body: JSON.stringify({
        name: draft.name,
        tagline: draft.tagline,
        targetAudience: draft.targetAudience,
        monthlyPriceCents: draft.monthlyPriceCents,
        annualPriceCents: draft.annualPriceCents,
        trialDays: draft.trialDays,
        isActive: draft.isActive,
        isFeatured: draft.isFeatured,
        limitsJson: draft.limitsJson,
        featuresJson: draft.featuresJson,
      }),
    });
    return parseJsonOrThrow<{ plan: SaasPlanRecord }>(
      res,
      `No se pudo guardar el plan ${draft.name}.`,
    );
  },

  async runBillingCycle(token) {
    const res = await fetch('/api/owner/billing/run-cycle', {
      method: 'POST',
      headers: buildAuthHeaders(token),
    });
    return parseJsonOrThrow(res, 'No se pudo ejecutar el ciclo de cobros.');
  },

  async updateLeadStatus(token, leadId, status) {
    const res = await fetch(`/api/owner/leads/${leadId}/status`, {
      method: 'PATCH',
      headers: buildAuthHeaders(token),
      body: JSON.stringify({ status }),
    });
    return parseJsonOrThrow<{ lead: SaasLeadRecord }>(res, 'Error actualizando lead.');
  },

  async approvePlanRequest(token, requestId, reviewNotes) {
    const res = await fetch(`/api/owner/plan-requests/${requestId}/approve`, {
      method: 'POST',
      headers: buildAuthHeaders(token),
      body: JSON.stringify({ reviewNotes }),
    });
    return parseJsonOrThrow<{ tenant: TenantWithStats }>(
      res,
      'No se pudo confirmar el cambio de plan.',
    );
  },

  async rejectPlanRequest(token, requestId, reviewNotes) {
    const res = await fetch(`/api/owner/plan-requests/${requestId}/reject`, {
      method: 'POST',
      headers: buildAuthHeaders(token),
      body: JSON.stringify({ reviewNotes }),
    });
    await parseJsonOrThrow<unknown>(res, 'No se pudo rechazar la solicitud.');
  },

  async publishSystemVersion(token, input) {
    const res = await fetch('/api/owner/system-version', {
      method: 'POST',
      headers: buildAuthHeaders(token),
      body: JSON.stringify(input),
    });
    return parseJsonOrThrow(res, 'No se pudo publicar la versión del sistema.');
  },
};
