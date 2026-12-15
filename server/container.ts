import * as ai from './ai.ts';
import { TcpEscPosPrinterAdapter } from './adapters/escPosPrinterAdapter.ts';
import { NominatimGeocoderAdapter } from './adapters/nominatimGeocoderAdapter.ts';
import {
  DINER_SESSION_COOKIE,
  OWNER_SESSION_COOKIE,
  STAFF_SESSION_COOKIE,
  clearSessionCookie,
  readCookieValue,
  setSessionCookie,
  signRestaurantSessionToken,
  verifyRestaurantSessionToken,
} from './authSession.ts';
import {
  getPublicFirebaseWebConfig,
  verifyFirebaseGoogleIdToken,
} from './googleAuthVerifier.ts';
import {
  defaultHttpGuards,
  isTrustedCorsOrWsOrigin,
} from './httpContext.ts';
import type {
  AdminRouterDeps,
  AuthRouterDeps,
  DinerRouterDeps,
  OwnerRouterDeps,
  PublicRouterDeps,
  RealtimeHubPort,
  RlsRunnerPort,
  SchedulerStatePort,
  SessionPort,
  StaffRouterDeps,
  WebhooksRouterDeps,
  WsHubAuthPort,
} from './ports/index.ts';
import {
  isSessionTokenRevoked,
  revokeSessionToken,
} from './sessionRevocation.ts';
import { runSchedulerTick, type SchedulerCallbacks } from './scheduler.ts';
import {
  broadcastPlanUpdated,
  broadcastSystemVersionUpdated,
  broadcastToRoom,
} from './wsHub.ts';
import * as blocksRepo from '../src/db/blocksRepository.ts';
import { createPool } from '../src/db/index.ts';
import * as repo from '../src/db/repository.ts';
import { runWithGlobalRls, runWithTenantRls } from '../src/db/rls.ts';

export interface ServerContainer {
  realtime: RealtimeHubPort;
  session: SessionPort;
  rls: RlsRunnerPort;
  schedulerState: SchedulerStatePort;
  schedulerCallbacks: SchedulerCallbacks;
  wsHubAuth: WsHubAuthPort;
  authRouterDeps: AuthRouterDeps;
  dinerRouterDeps: DinerRouterDeps;
  webhooksRouterDeps: WebhooksRouterDeps;
  publicRouterDeps: PublicRouterDeps;
  staffRouterDeps: StaffRouterDeps;
  adminRouterDeps: AdminRouterDeps;
  ownerRouterDeps: OwnerRouterDeps;
}

export function createServerContainer(): ServerContainer {
  const realtime: RealtimeHubPort = {
    broadcastToRoom,
    broadcastPlanUpdated,
    broadcastSystemVersionUpdated,
  };

  const session: SessionPort = {
    staffCookieName: STAFF_SESSION_COOKIE,
    ownerCookieName: OWNER_SESSION_COOKIE,
    dinerCookieName: DINER_SESSION_COOKIE,
    readCookieValue,
    setSessionCookie,
    clearSessionCookie,
    signSessionToken: signRestaurantSessionToken,
    verifySessionToken: verifyRestaurantSessionToken,
    revokeSessionToken,
    isSessionTokenRevoked,
  };

  const rls: RlsRunnerPort = {
    runWithTenantRls: (tenantId, fn) => runWithTenantRls(createPool(), tenantId, fn),
    runWithGlobalRls: (fn) => runWithGlobalRls(createPool(), fn),
  };

  const schedulerState: SchedulerStatePort = {
    getSchedulerState: repo.getSchedulerStateSnapshot,
    markBillingRunAt: repo.markSchedulerBillingRunAt,
    markPurgeRunAt: repo.markSchedulerPurgeRunAt,
  };

  const schedulerCallbacks: SchedulerCallbacks = {
    stateStore: schedulerState,
    onBillingCycle: () => repo.runSubscriptionRenewalCycle(),
    onPurgeLogs: (days) => repo.purgeExpiredLogsByRetention(days),
    onReservationReminders: () => repo.runReservationRemindersSweep(),
    onBrainSweep: () => blocksRepo.runBrainSweepForAllActiveTenants(),
  };

  const printer = new TcpEscPosPrinterAdapter();
  const geocoder = new NominatimGeocoderAdapter();

  const wsHubAuth: WsHubAuthPort = {
    getQRSessionById: repo.getQRSessionById,
    getUserMembershipForTenant: repo.getUserMembershipForTenant,
    isGlobalOwnerActive: repo.isGlobalOwnerActive,
    verifySessionToken: verifyRestaurantSessionToken,
    isSessionTokenRevoked,
    isTrustedOrigin: isTrustedCorsOrWsOrigin,
  };

  const authRouterDeps: AuthRouterDeps = {
    authRepo: {
      authenticateRestaurantUser: repo.authenticateRestaurantUser,
      isUserActiveByEmail: repo.isUserActiveByEmail,
      getUserMembershipsByEmail: repo.getUserMembershipsByEmail,
      changeUserPasswordByEmail: repo.changeUserPasswordByEmail,
      requestPublicPasswordResetCode: repo.requestPublicPasswordResetCode,
      redeemPasswordResetCode: repo.redeemPasswordResetCode,
    },
    session,
    http: defaultHttpGuards,
  };

  const webhooksRouterDeps: WebhooksRouterDeps = {
    webhooksRepo: {
      processMercadoPagoWebhook: repo.processMercadoPagoWebhook,
      processSaasMpWebhook: repo.processSaasMpWebhook,
    },
    rls,
    realtime,
    http: defaultHttpGuards,
  };

  const publicRouterDeps: PublicRouterDeps = {
    saas: {
      getSaasSettings: repo.getSaasSettings,
      listSaasPlans: repo.listSaasPlans,
      startPublicOnboarding: repo.startPublicOnboarding,
      verifyAndProvisionOnboarding: repo.verifyAndProvisionOnboarding,
      createSaasLead: repo.createSaasLead,
      createErrorReport: repo.createErrorReport,
      isGlobalOwnerActive: repo.isGlobalOwnerActive,
      getUserMembershipForTenant: repo.getUserMembershipForTenant,
      startOrResumeLiveDemoSession: repo.startOrResumeLiveDemoSession,
    },
    diner: {
      openOrResumeQRSession: repo.openOrResumeQRSession,
      getQRSessionById: repo.getQRSessionById,
      getPublicOrdersForSession: repo.getPublicOrdersForSession,
      createOrderFromQR: repo.createOrderFromQR,
      createTableRequest: repo.createTableRequest,
      createQrPaymentIntent: repo.createQrPaymentIntent,
      submitGuestFeedback: repo.submitGuestFeedback,
      getDinerUserProfileByUid: repo.getDinerUserProfileByUid,
    },
    discovery: {
      listPublicDiscoveryVenues: repo.listPublicDiscoveryVenues,
      getPublicDiscoveryVenueDetail: repo.getPublicDiscoveryVenueDetail,
      getPublicVenueBySlug: repo.getPublicVenueBySlug,
      createPublicReservation: repo.createPublicReservation,
    },
    delivery: {
      getPublicStorefrontBySlug: blocksRepo.getPublicStorefrontBySlug,
      createPublicDeliveryOrder: blocksRepo.createPublicDeliveryOrder,
      getPublicDeliveryOrderStatus: blocksRepo.getPublicDeliveryOrderStatus,
    },
    ai: {
      runDinerAssistant: ai.runDinerAssistant,
    },
    session,
    realtime,
    http: defaultHttpGuards,
  };

  const staffRouterDeps: StaffRouterDeps = {
    staffOps: {
      assertTenantFeature: repo.assertTenantFeature,
      getTenantWorkspace: repo.getTenantWorkspace,
      acknowledgeTenantVersion: repo.acknowledgeTenantVersion,
      transitionOrderStatus: repo.transitionOrderStatus,
      updateTableStatus: repo.updateTableStatus,
      resetTableSession: repo.resetTableSession,
      confirmQrPaymentIntentByStaff: repo.confirmQrPaymentIntentByStaff,
      updateGuestFeedbackStatus: repo.updateGuestFeedbackStatus,
      resolveTableRequest: repo.resolveTableRequest,
      createManualOrder: repo.createManualOrder,
      editOrderItems: repo.editOrderItems,
      switchStaffSessionByPin: repo.switchStaffSessionByPin,
      moveTableOrders: repo.moveTableOrders,
      mergeTables: repo.mergeTables,
      unmergeTable: repo.unmergeTable,
      getTenantPrinterConfig: repo.getTenantPrinterConfig,
      assertSafePrinterTcpTarget: repo.assertSafePrinterTcpTarget,
    },
    printer,
    rls,
    session,
    realtime,
    http: defaultHttpGuards,
  };

  const adminRouterDeps: AdminRouterDeps = {
    menu: {
      createCategory: repo.createCategory,
      updateCategory: repo.updateCategory,
      deleteCategory: repo.deleteCategory,
      createProduct: repo.createProduct,
      updateProduct: repo.updateProduct,
      deleteProduct: repo.deleteProduct,
      toggleProductAvailability: repo.toggleProductAvailability,
      toggleProductAiPromoted: repo.toggleProductAiPromoted,
      commitImportedMenu: repo.commitImportedMenu,
    },
    venue: {
      assertTenantFeature: repo.assertTenantFeature,
      assertBranchBelongsToTenant: repo.assertBranchBelongsToTenant,
      createBranch: repo.createBranch,
      updateBranch: repo.updateBranch,
      createDiningRoom: repo.createDiningRoom,
      updateDiningRoom: repo.updateDiningRoom,
      deleteDiningRoom: repo.deleteDiningRoom,
      createTable: repo.createTable,
      updateTable: repo.updateTable,
      deleteTable: repo.deleteTable,
      createReservation: repo.createReservation,
      updateReservationStatus: repo.updateReservationStatus,
    },
    geocoder,
    staff: {
      createOrUpdateTenantUserPassword: repo.createOrUpdateTenantUserPassword,
      setStaffMemberPin: repo.setStaffMemberPin,
      updateStaffMemberPermissions: repo.updateStaffMemberPermissions,
      setMembershipStatus: repo.setMembershipStatus,
      deleteMembership: repo.deleteMembership,
      createStaffPasswordResetCode: repo.createStaffPasswordResetCode,
    },
    settings: {
      updateTenantPrinterSettings: repo.updateTenantPrinterSettings,
      updateTenantOnboardingProgress: repo.updateTenantOnboardingProgress,
      getTenantEntitlements: repo.getTenantEntitlements,
      getTenantSubscriptionDetails: repo.getTenantSubscriptionDetails,
      checkoutTenantSubscription: repo.checkoutTenantSubscription,
      cancelTenantPlanChangeRequest: repo.cancelTenantPlanChangeRequest,
      cancelTenantAutoRenew: repo.cancelTenantAutoRenew,
      updateTenantPaymentSettings: repo.updateTenantPaymentSettings,
      updateTenantReputationSettings: repo.updateTenantReputationSettings,
      getTenantPortableExport: repo.getTenantPortableExport,
    },
    cash: {
      markOrderPaidBasic: repo.markOrderPaidBasic,
      getCashierWorkspace: repo.getCashierWorkspace,
      upsertFiscalConfig: repo.upsertFiscalConfig,
      runAfipConnectionTest: repo.runAfipConnectionTest,
      openCashRegister: repo.openCashRegister,
      createCashMovement: repo.createCashMovement,
      createInvoiceAndPayment: repo.createInvoiceAndPayment,
      sendDigitalInvoiceReceipt: repo.sendDigitalInvoiceReceipt,
      createCreditNoteForInvoice: repo.createCreditNoteForInvoice,
      closeCashRegister: repo.closeCashRegister,
      createFiscalClosure: repo.createFiscalClosure,
      generateAccountingZipForTenant: blocksRepo.generateAccountingZipForTenant,
    },
    stock: {
      getSimpleStockWorkspace: repo.getSimpleStockWorkspace,
      upsertSimpleProductStock: repo.upsertSimpleProductStock,
      adjustSimpleProductStock: repo.adjustSimpleProductStock,
      getAdminAnalyticsSnapshot: repo.getAdminAnalyticsSnapshot,
      getExecutivePulseSnapshot: repo.getExecutivePulseSnapshot,
      getNightlyCashSummary: repo.getNightlyCashSummary,
    },
    deliveryCrm: {
      updateTenantDeliverySettings: blocksRepo.updateTenantDeliverySettings,
      getCrmAndDeliveryWorkspace: blocksRepo.getCrmAndDeliveryWorkspace,
      getAdminFlashOffersWorkspace: blocksRepo.getAdminFlashOffersWorkspace,
      listTenantFlashOffers: blocksRepo.listTenantFlashOffers,
      createFlashOffer: blocksRepo.createFlashOffer,
      stopFlashOffer: blocksRepo.stopFlashOffer,
      deleteFlashOffer: blocksRepo.deleteFlashOffer,
      createPromotion: blocksRepo.createPromotion,
      togglePromotionStatus: blocksRepo.togglePromotionStatus,
      deletePromotion: blocksRepo.deletePromotion,
      listMessageDeliveries: blocksRepo.listMessageDeliveries,
      sendTestMessaging: blocksRepo.sendTestMessaging,
    },
    ai: {
      importMenuFromUpload: ai.importMenuFromUpload,
      generateAdminInsights: ai.generateAdminInsights,
      runAdminCopilotChat: ai.runAdminCopilotChat,
    },
    brain: {
      getBrainWorkspace: blocksRepo.getBrainWorkspace,
      updateBrainConfig: blocksRepo.updateBrainConfig,
      updateProductDirectCost: blocksRepo.updateProductDirectCost,
      runBrainSweepForTenant: blocksRepo.runBrainSweepForTenant,
      revertBrainDecision: blocksRepo.revertBrainDecision,
      approveBrainDecision: blocksRepo.approveBrainDecision,
      dismissBrainDecision: blocksRepo.dismissBrainDecision,
    },
    realtime,
    http: defaultHttpGuards,
  };

  const ownerRouterDeps: OwnerRouterDeps = {
    auth: {
      getOwnerAuthStatus: repo.getOwnerAuthStatus,
      setupInitialGlobalOwner: repo.setupInitialGlobalOwner,
      authenticateGlobalOwner: repo.authenticateGlobalOwner,
      isGlobalOwnerActive: repo.isGlobalOwnerActive,
      changeUserPasswordByEmail: repo.changeUserPasswordByEmail,
    },
    tenants: {
      getOwnerOverview: repo.getOwnerOverview,
      getOwnerTenantsTelemetry: repo.getOwnerTenantsTelemetry,
      createTenantWithDefaults: repo.createTenantWithDefaults,
      tenantExists: repo.tenantExists,
      createOrUpdateTenantUserPassword: repo.createOrUpdateTenantUserPassword,
      updateTenantStatus: repo.updateTenantStatus,
      updateTenantDetails: repo.updateTenantDetails,
      resetTenantToDefaults: repo.resetTenantToDefaults,
      deleteTenantPermanently: repo.deleteTenantPermanently,
    },
    plansBilling: {
      approvePlanChangeRequest: repo.approvePlanChangeRequest,
      rejectPlanChangeRequest: repo.rejectPlanChangeRequest,
      listSaasPlans: repo.listSaasPlans,
      updateSaasPlan: repo.updateSaasPlan,
      ownerUpdateTenantPlanAndBilling: repo.ownerUpdateTenantPlanAndBilling,
      runSubscriptionRenewalCycle: repo.runSubscriptionRenewalCycle,
      updateSaasLeadStatus: repo.updateSaasLeadStatus,
    },
    settings: {
      listErrorReportsForOwner: repo.listErrorReportsForOwner,
      updateErrorReportStatus: repo.updateErrorReportStatus,
      getSaasSettings: repo.getSaasSettings,
      updateSaasSettings: repo.updateSaasSettings,
      getTenantAiSettingsSnapshot: repo.getTenantAiSettingsSnapshot,
      updateTenantAiOverride: repo.updateTenantAiOverride,
      updateOwnerSystemVersion: repo.updateOwnerSystemVersion,
      purgeExpiredLogsByRetention: repo.purgeExpiredLogsByRetention,
      listMessageDeliveries: blocksRepo.listMessageDeliveries,
      sendTestMessaging: blocksRepo.sendTestMessaging,
    },
    ai: {
      listLocalOllamaModels: ai.listLocalOllamaModels,
      testAiConnection: ai.testAiConnection,
    },
    scheduler: {
      runNow: () => runSchedulerTick(schedulerCallbacks, true),
    },
    session,
    realtime,
    http: defaultHttpGuards,
  };

  const dinerRouterDeps: DinerRouterDeps = {
    dinerAccounts: {
      registerDinerAccount: repo.registerDinerAccount,
      authenticateDinerLocal: repo.authenticateDinerLocal,
      authenticateDinerWithGoogle: repo.authenticateDinerWithGoogle,
      getDinerUserProfileByUid: repo.getDinerUserProfileByUid,
      listDinerSavedItems: repo.listDinerSavedItems,
      saveDinerItem: repo.saveDinerItem,
      updateDinerSavedItemNote: repo.updateDinerSavedItemNote,
      deleteDinerSavedItem: repo.deleteDinerSavedItem,
      getPublicRecommendationByShareCode: repo.getPublicRecommendationByShareCode,
      resolveSibericaQrToken: repo.resolveSibericaQrToken,
    },
    discovery: publicRouterDeps.discovery,
    realtime,
    verifyGoogleIdToken: verifyFirebaseGoogleIdToken,
    getPublicGoogleConfig: getPublicFirebaseWebConfig,
    session,
    http: defaultHttpGuards,
  };

  return {
    realtime,
    session,
    rls,
    schedulerState,
    schedulerCallbacks,
    wsHubAuth,
    authRouterDeps,
    dinerRouterDeps,
    webhooksRouterDeps,
    publicRouterDeps,
    staffRouterDeps,
    adminRouterDeps,
    ownerRouterDeps,
  };
}

export const defaultServerContainer = createServerContainer();
