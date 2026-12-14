import type express from 'express';
import type { StaffRole } from '../../src/db/repository.ts';

export interface StaffActorContext {
  uid: string;
  email: string;
  role: StaffRole;
  tenantId: number;
}

export interface OwnerActorContext {
  uid: string;
  email: string;
  displayName: string;
}

export interface RealtimeHubPort {
  broadcastToRoom(room: string, event: string, payload: unknown): void;
  broadcastPlanUpdated(plan: unknown): void;
  broadcastSystemVersionUpdated(payload: {
    systemVersion: string;
    systemVersionNotes: string;
    systemVersionUpdatedAt: string;
  }): void;
}

export interface SessionPort {
  readonly staffCookieName: string;
  readonly ownerCookieName: string;
  readonly dinerCookieName?: string;
  readCookieValue(cookieHeader: string | undefined, name: string): string | null;
  setSessionCookie(
    req: express.Request,
    res: express.Response,
    name: string,
    token: string,
    maxAgeSeconds?: number,
  ): void;
  clearSessionCookie(req: express.Request, res: express.Response, name: string): void;
  signSessionToken(
    user: { uid: string; email: string; displayName: string },
    scope: 'staff' | 'owner' | 'diner',
  ): string;
  verifySessionToken(
    token: string,
    expectedScope?: 'staff' | 'owner' | 'diner',
  ): {
    uid: string;
    email: string;
    displayName: string;
    scope?: 'staff' | 'owner' | 'diner';
    jti?: string;
    iat?: number;
    exp?: number;
  } | null;
  revokeSessionToken?(token: string, expectedScope?: 'staff' | 'owner' | 'diner'): Promise<void>;
  isSessionTokenRevoked?(session: {
    email: string;
    scope: 'staff' | 'owner' | 'diner';
    jti: string;
    iat: number;
  }): Promise<boolean>;
}

export interface HttpGuardsPort {
  requireStaffActor(
    req: express.Request,
    allowedRoles: StaffRole[],
  ): Promise<StaffActorContext>;
  requireOwnerActor(req: express.Request): Promise<OwnerActorContext>;
  rateLimitMiddleware(maxRequests: number, windowMs: number): express.RequestHandler;
  readBearerToken(req: express.Request): string | null;
  isSafeCookieMutationRequest(req: express.Request): boolean;
  resolveSafePublicBaseUrl(req: express.Request): string;
  sendRouteError(
    res: express.Response,
    err: unknown,
    fallbackStatus?: number,
    fallbackMessage?: string,
  ): void;
}

export interface RlsRunnerPort {
  runWithTenantRls<T>(tenantId: number, fn: () => Promise<T>): Promise<T>;
  runWithGlobalRls<T>(fn: () => Promise<T>): Promise<T>;
}

export interface EscPosPrinterPort {
  sendRawTicketTcp(host: string, port: number, payload: Buffer): Promise<void>;
}

export interface GeocodeLookupResult {
  latitude: number;
  longitude: number;
  formattedAddress: string;
  placeId: string;
  provider: string;
}

export interface GeocoderPort {
  geocodeAddress(address: string): Promise<GeocodeLookupResult>;
}

export interface SchedulerStateSnapshot {
  id: number;
  autoBillingEnabled: boolean;
  auditRetentionDays: number;
  lastBillingRunAt: Date | string | null;
  lastPurgeRunAt: Date | string | null;
}

export interface SchedulerStatePort {
  getSchedulerState(): Promise<SchedulerStateSnapshot | null>;
  markBillingRunAt(settingsId: number, timestamp: Date): Promise<void>;
  markPurgeRunAt(settingsId: number, timestamp: Date): Promise<void>;
}

export interface SchedulerRunSummary {
  ranBilling: boolean;
  ranPurge: boolean;
  ranReservationReminders: boolean;
  skippedReason?: string;
}

export interface SchedulerRunnerPort {
  runNow(): Promise<SchedulerRunSummary>;
}
