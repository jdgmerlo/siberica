import type * as ai from '../ai.ts';
import type * as blocks from '../../src/db/blocksRepository.ts';
import type * as repo from '../../src/db/repository.ts';
import type {
  EscPosPrinterPort,
  GeocoderPort,
  HttpGuardsPort,
  RealtimeHubPort,
  RlsRunnerPort,
  SchedulerRunnerPort,
  SessionPort,
} from './commonPorts.ts';

export interface AuthRepositoryPort {
  authenticateRestaurantUser: typeof repo.authenticateRestaurantUser;
  isUserActiveByEmail: typeof repo.isUserActiveByEmail;
  getUserMembershipsByEmail: typeof repo.getUserMembershipsByEmail;
  changeUserPasswordByEmail: typeof repo.changeUserPasswordByEmail;
  requestPublicPasswordResetCode: typeof repo.requestPublicPasswordResetCode;
  redeemPasswordResetCode: typeof repo.redeemPasswordResetCode;
}

export interface AuthRouterDeps {
  authRepo: AuthRepositoryPort;
  session: SessionPort;
  http: HttpGuardsPort;
}

export interface WebhooksRepositoryPort {
  processMercadoPagoWebhook: typeof repo.processMercadoPagoWebhook;
  processSaasMpWebhook: typeof repo.processSaasMpWebhook;
}

export interface WebhooksRouterDeps {
  webhooksRepo: WebhooksRepositoryPort;
  rls: RlsRunnerPort;
  realtime: RealtimeHubPort;
  http: HttpGuardsPort;
}

export interface PublicSaasPort {
  getSaasSettings: typeof repo.getSaasSettings;
  listSaasPlans: typeof repo.listSaasPlans;
  startPublicOnboarding: typeof repo.startPublicOnboarding;
  verifyAndProvisionOnboarding: typeof repo.verifyAndProvisionOnboarding;
  createSaasLead: typeof repo.createSaasLead;
  createErrorReport: typeof repo.createErrorReport;
  isGlobalOwnerActive: typeof repo.isGlobalOwnerActive;
  getUserMembershipForTenant: typeof repo.getUserMembershipForTenant;
  startOrResumeLiveDemoSession: typeof repo.startOrResumeLiveDemoSession;
}

export interface PublicDinerPort {
  openOrResumeQRSession: typeof repo.openOrResumeQRSession;
  getQRSessionById: typeof repo.getQRSessionById;
  getPublicOrdersForSession: typeof repo.getPublicOrdersForSession;
  createOrderFromQR: typeof repo.createOrderFromQR;
  createTableRequest: typeof repo.createTableRequest;
  createQrPaymentIntent: typeof repo.createQrPaymentIntent;
  submitGuestFeedback: typeof repo.submitGuestFeedback;
  getDinerUserProfileByUid?: typeof repo.getDinerUserProfileByUid;
}

export interface PublicDiscoveryAndBookingPort {
  listPublicDiscoveryVenues: typeof repo.listPublicDiscoveryVenues;
  getPublicDiscoveryVenueDetail: typeof repo.getPublicDiscoveryVenueDetail;
  getPublicVenueBySlug: typeof repo.getPublicVenueBySlug;
  createPublicReservation: typeof repo.createPublicReservation;
}

export interface PublicDeliveryPort {
  getPublicStorefrontBySlug: typeof blocks.getPublicStorefrontBySlug;
  createPublicDeliveryOrder: typeof blocks.createPublicDeliveryOrder;
  getPublicDeliveryOrderStatus: typeof blocks.getPublicDeliveryOrderStatus;
}

export interface PublicAiPort {
  runDinerAssistant: typeof ai.runDinerAssistant;
}

export interface PublicRouterDeps {
  saas: PublicSaasPort;
  diner: PublicDinerPort;
  discovery: PublicDiscoveryAndBookingPort;
  delivery: PublicDeliveryPort;
  ai: PublicAiPort;
  session: SessionPort;
  realtime: RealtimeHubPort;
  http: HttpGuardsPort;
}

export interface StaffOperationsPort {
  assertTenantFeature: typeof repo.assertTenantFeature;
  getTenantWorkspace: typeof repo.getTenantWorkspace;
  acknowledgeTenantVersion: typeof repo.acknowledgeTenantVersion;
  transitionOrderStatus: typeof repo.transitionOrderStatus;
  updateTableStatus: typeof repo.updateTableStatus;
  resetTableSession: typeof repo.resetTableSession;
  confirmQrPaymentIntentByStaff: typeof repo.confirmQrPaymentIntentByStaff;
  updateGuestFeedbackStatus: typeof repo.updateGuestFeedbackStatus;
  resolveTableRequest: typeof repo.resolveTableRequest;
  createManualOrder: typeof repo.createManualOrder;
  editOrderItems: typeof repo.editOrderItems;
  switchStaffSessionByPin: typeof repo.switchStaffSessionByPin;
  moveTableOrders: typeof repo.moveTableOrders;
  mergeTables: typeof repo.mergeTables;
  unmergeTable: typeof repo.unmergeTable;
  getTenantPrinterConfig: typeof repo.getTenantPrinterConfig;
  assertSafePrinterTcpTarget: typeof repo.assertSafePrinterTcpTarget;
}

export interface StaffRouterDeps {
  staffOps: StaffOperationsPort;
  printer: EscPosPrinterPort;
  rls: RlsRunnerPort;
  session: SessionPort;
  realtime: RealtimeHubPort;
  http: HttpGuardsPort;
}

export interface AdminMenuPort {
  createCategory: typeof repo.createCategory;
  updateCategory: typeof repo.updateCategory;
  deleteCategory: typeof repo.deleteCategory;
  createProduct: typeof repo.createProduct;
  updateProduct: typeof repo.updateProduct;
  deleteProduct: typeof repo.deleteProduct;
  toggleProductAvailability: typeof repo.toggleProductAvailability;
  toggleProductAiPromoted: typeof repo.toggleProductAiPromoted;
  commitImportedMenu: typeof repo.commitImportedMenu;
}

export interface AdminVenuePort {
  assertTenantFeature: typeof repo.assertTenantFeature;
  assertBranchBelongsToTenant: typeof repo.assertBranchBelongsToTenant;
  createBranch: typeof repo.createBranch;
  updateBranch: typeof repo.updateBranch;
  createDiningRoom: typeof repo.createDiningRoom;
  updateDiningRoom: typeof repo.updateDiningRoom;
  deleteDiningRoom: typeof repo.deleteDiningRoom;
  createTable: typeof repo.createTable;
  updateTable: typeof repo.updateTable;
  deleteTable: typeof repo.deleteTable;
  createReservation: typeof repo.createReservation;
  updateReservationStatus: typeof repo.updateReservationStatus;
}

export interface AdminStaffPort {
  createOrUpdateTenantUserPassword: typeof repo.createOrUpdateTenantUserPassword;
  setStaffMemberPin: typeof repo.setStaffMemberPin;
  updateStaffMemberPermissions: typeof repo.updateStaffMemberPermissions;
  setMembershipStatus: typeof repo.setMembershipStatus;
  deleteMembership: typeof repo.deleteMembership;
  createStaffPasswordResetCode: typeof repo.createStaffPasswordResetCode;
}

export interface AdminSettingsSubscriptionPort {
  updateTenantPrinterSettings: typeof repo.updateTenantPrinterSettings;
  updateTenantOnboardingProgress: typeof repo.updateTenantOnboardingProgress;
  getTenantEntitlements: typeof repo.getTenantEntitlements;
  getTenantSubscriptionDetails: typeof repo.getTenantSubscriptionDetails;
  checkoutTenantSubscription: typeof repo.checkoutTenantSubscription;
  cancelTenantPlanChangeRequest: typeof repo.cancelTenantPlanChangeRequest;
  cancelTenantAutoRenew: typeof repo.cancelTenantAutoRenew;
  updateTenantPaymentSettings: typeof repo.updateTenantPaymentSettings;
  updateTenantReputationSettings: typeof repo.updateTenantReputationSettings;
  getTenantPortableExport: typeof repo.getTenantPortableExport;
}

export interface AdminCashFiscalPort {
  markOrderPaidBasic: typeof repo.markOrderPaidBasic;
  getCashierWorkspace: typeof repo.getCashierWorkspace;
  upsertFiscalConfig: typeof repo.upsertFiscalConfig;
  runAfipConnectionTest: typeof repo.runAfipConnectionTest;
  openCashRegister: typeof repo.openCashRegister;
  createCashMovement: typeof repo.createCashMovement;
  createInvoiceAndPayment: typeof repo.createInvoiceAndPayment;
  sendDigitalInvoiceReceipt: typeof repo.sendDigitalInvoiceReceipt;
  createCreditNoteForInvoice: typeof repo.createCreditNoteForInvoice;
  closeCashRegister: typeof repo.closeCashRegister;
  createFiscalClosure: typeof repo.createFiscalClosure;
  generateAccountingZipForTenant: typeof blocks.generateAccountingZipForTenant;
}

export interface AdminStockEngineeringPort {
  getSimpleStockWorkspace: typeof repo.getSimpleStockWorkspace;
  upsertSimpleProductStock: typeof repo.upsertSimpleProductStock;
  adjustSimpleProductStock: typeof repo.adjustSimpleProductStock;
  getAdminAnalyticsSnapshot: typeof repo.getAdminAnalyticsSnapshot;
  getExecutivePulseSnapshot: typeof repo.getExecutivePulseSnapshot;
  getNightlyCashSummary: typeof repo.getNightlyCashSummary;
}

export interface AdminDeliveryCrmPort {
  updateTenantDeliverySettings: typeof blocks.updateTenantDeliverySettings;
  getCrmAndDeliveryWorkspace: typeof blocks.getCrmAndDeliveryWorkspace;
  getAdminFlashOffersWorkspace: typeof blocks.getAdminFlashOffersWorkspace;
  listTenantFlashOffers: typeof blocks.listTenantFlashOffers;
  createFlashOffer: typeof blocks.createFlashOffer;
  stopFlashOffer: typeof blocks.stopFlashOffer;
  deleteFlashOffer: typeof blocks.deleteFlashOffer;
  createPromotion: typeof blocks.createPromotion;
  togglePromotionStatus: typeof blocks.togglePromotionStatus;
  deletePromotion: typeof blocks.deletePromotion;
  listMessageDeliveries: typeof blocks.listMessageDeliveries;
  sendTestMessaging: typeof blocks.sendTestMessaging;
}

export interface AdminAiPort {
  importMenuFromUpload: typeof ai.importMenuFromUpload;
  generateAdminInsights: typeof ai.generateAdminInsights;
  runAdminCopilotChat: typeof ai.runAdminCopilotChat;
}

export interface AdminBrainPort {
  getBrainWorkspace: typeof blocks.getBrainWorkspace;
  updateBrainConfig: typeof blocks.updateBrainConfig;
  updateProductDirectCost: typeof blocks.updateProductDirectCost;
  runBrainSweepForTenant: typeof blocks.runBrainSweepForTenant;
  revertBrainDecision: typeof blocks.revertBrainDecision;
  approveBrainDecision: typeof blocks.approveBrainDecision;
  dismissBrainDecision: typeof blocks.dismissBrainDecision;
}

export interface AdminRouterDeps {
  menu: AdminMenuPort;
  venue: AdminVenuePort;
  geocoder: GeocoderPort;
  staff: AdminStaffPort;
  settings: AdminSettingsSubscriptionPort;
  cash: AdminCashFiscalPort;
  stock: AdminStockEngineeringPort;
  deliveryCrm: AdminDeliveryCrmPort;
  ai: AdminAiPort;
  brain: AdminBrainPort;
  realtime: RealtimeHubPort;
  http: HttpGuardsPort;
}

export interface OwnerAuthPort {
  getOwnerAuthStatus: typeof repo.getOwnerAuthStatus;
  setupInitialGlobalOwner: typeof repo.setupInitialGlobalOwner;
  authenticateGlobalOwner: typeof repo.authenticateGlobalOwner;
  isGlobalOwnerActive: typeof repo.isGlobalOwnerActive;
  changeUserPasswordByEmail: typeof repo.changeUserPasswordByEmail;
}

export interface OwnerTenantsPort {
  getOwnerOverview: typeof repo.getOwnerOverview;
  getOwnerTenantsTelemetry: typeof repo.getOwnerTenantsTelemetry;
  createTenantWithDefaults: typeof repo.createTenantWithDefaults;
  tenantExists: typeof repo.tenantExists;
  createOrUpdateTenantUserPassword: typeof repo.createOrUpdateTenantUserPassword;
  updateTenantStatus: typeof repo.updateTenantStatus;
  updateTenantDetails: typeof repo.updateTenantDetails;
  resetTenantToDefaults: typeof repo.resetTenantToDefaults;
  deleteTenantPermanently: typeof repo.deleteTenantPermanently;
}

export interface OwnerPlansBillingPort {
  approvePlanChangeRequest: typeof repo.approvePlanChangeRequest;
  rejectPlanChangeRequest: typeof repo.rejectPlanChangeRequest;
  listSaasPlans: typeof repo.listSaasPlans;
  updateSaasPlan: typeof repo.updateSaasPlan;
  ownerUpdateTenantPlanAndBilling: typeof repo.ownerUpdateTenantPlanAndBilling;
  runSubscriptionRenewalCycle: typeof repo.runSubscriptionRenewalCycle;
  updateSaasLeadStatus: typeof repo.updateSaasLeadStatus;
}

export interface OwnerSettingsTelemetryPort {
  listErrorReportsForOwner: typeof repo.listErrorReportsForOwner;
  updateErrorReportStatus: typeof repo.updateErrorReportStatus;
  getSaasSettings: typeof repo.getSaasSettings;
  updateSaasSettings: typeof repo.updateSaasSettings;
  getTenantAiSettingsSnapshot: typeof repo.getTenantAiSettingsSnapshot;
  updateTenantAiOverride: typeof repo.updateTenantAiOverride;
  updateOwnerSystemVersion: typeof repo.updateOwnerSystemVersion;
  purgeExpiredLogsByRetention: typeof repo.purgeExpiredLogsByRetention;
  listMessageDeliveries: typeof blocks.listMessageDeliveries;
  sendTestMessaging: typeof blocks.sendTestMessaging;
}

export interface OwnerAiDiagnosticsPort {
  listLocalOllamaModels: typeof ai.listLocalOllamaModels;
  testAiConnection: typeof ai.testAiConnection;
}

export interface OwnerRouterDeps {
  auth: OwnerAuthPort;
  tenants: OwnerTenantsPort;
  plansBilling: OwnerPlansBillingPort;
  settings: OwnerSettingsTelemetryPort;
  ai: OwnerAiDiagnosticsPort;
  scheduler: SchedulerRunnerPort;
  session: SessionPort;
  realtime: RealtimeHubPort;
  http: HttpGuardsPort;
}

export interface WsHubAuthPort {
  getQRSessionById: typeof repo.getQRSessionById;
  getUserMembershipForTenant: typeof repo.getUserMembershipForTenant;
  isGlobalOwnerActive: typeof repo.isGlobalOwnerActive;
  verifySessionToken: SessionPort['verifySessionToken'];
  isSessionTokenRevoked?: SessionPort['isSessionTokenRevoked'];
  isTrustedOrigin: (originHeader: string | undefined, hostHeader: string | undefined) => boolean;
}

export interface DinerAccountsPort {
  registerDinerAccount: typeof repo.registerDinerAccount;
  authenticateDinerLocal: typeof repo.authenticateDinerLocal;
  authenticateDinerWithGoogle: typeof repo.authenticateDinerWithGoogle;
  getDinerUserProfileByUid: typeof repo.getDinerUserProfileByUid;
  listDinerSavedItems: typeof repo.listDinerSavedItems;
  saveDinerItem: typeof repo.saveDinerItem;
  updateDinerSavedItemNote: typeof repo.updateDinerSavedItemNote;
  deleteDinerSavedItem: typeof repo.deleteDinerSavedItem;
  getPublicRecommendationByShareCode: typeof repo.getPublicRecommendationByShareCode;
  resolveSibericaQrToken: typeof repo.resolveSibericaQrToken;
}

export interface DinerRouterDeps {
  dinerAccounts: DinerAccountsPort;
  discovery?: PublicDiscoveryAndBookingPort;
  realtime?: RealtimeHubPort;
  verifyGoogleIdToken: (idToken: string) => Promise<{
    sub: string;
    email: string;
    emailVerified: boolean;
    displayName: string;
    avatarUrl: string;
  }>;
  getPublicGoogleConfig?: () => {
    enabled: boolean;
    apiKey: string;
    authDomain: string;
    projectId: string;
    appId: string;
  };
  session: SessionPort;
  http: HttpGuardsPort;
}

