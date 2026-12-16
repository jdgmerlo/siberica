import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export interface ProductVariantJson {
  id: string;
  name: string;
  priceDeltaCents: number;
}

export interface ModifierOptionJson {
  id: string;
  name: string;
  priceDeltaCents: number;
}

export interface ModifierGroupJson {
  id: string;
  name: string;
  required: boolean;
  options: ModifierOptionJson[];
}

export type ProductStation = 'kitchen' | 'bar';
export type PrinterConnectionMode = 'browser' | 'serial' | 'tcp';

export interface PrinterConfigJson {
  kitchenEnabled: boolean;
  kitchenMode: PrinterConnectionMode;
  kitchenTcpHost: string;
  kitchenTcpPort: number;
  barEnabled: boolean;
  barMode: PrinterConnectionMode;
  barTcpHost: string;
  barTcpPort: number;
  paperWidthMm: 58 | 80;
  autoPrintOnAccept: boolean;
}

export const DEFAULT_PRINTER_CONFIG_JSON: PrinterConfigJson = {
  kitchenEnabled: true,
  kitchenMode: 'browser',
  kitchenTcpHost: '',
  kitchenTcpPort: 9100,
  barEnabled: true,
  barMode: 'browser',
  barTcpHost: '',
  barTcpPort: 9100,
  paperWidthMm: 80,
  autoPrintOnAccept: false,
};

export interface ComboOptionJson {
  id: string;
  productId: number;
  productName: string;
  extraPriceCents: number;
}

export interface ComboGroupJson {
  id: string;
  name: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: ComboOptionJson[];
}

export interface StaffPermissionsJson {
  canCancelOrders: boolean;
  canEditAcceptedOrders: boolean;
  canApplyDiscounts: boolean;
  maxDiscountPercent: number;
  canIssueCreditNotes: boolean;
  canOpenCashDrawer: boolean;
}

export const DEFAULT_STAFF_PERMISSIONS_BY_ROLE: Record<
  'restaurant_admin' | 'waiter' | 'kitchen',
  StaffPermissionsJson
> = {
  restaurant_admin: {
    canCancelOrders: true,
    canEditAcceptedOrders: true,
    canApplyDiscounts: true,
    maxDiscountPercent: 100,
    canIssueCreditNotes: true,
    canOpenCashDrawer: true,
  },
  waiter: {
    canCancelOrders: false,
    canEditAcceptedOrders: false,
    canApplyDiscounts: false,
    maxDiscountPercent: 0,
    canIssueCreditNotes: false,
    canOpenCashDrawer: false,
  },
  kitchen: {
    canCancelOrders: false,
    canEditAcceptedOrders: false,
    canApplyDiscounts: false,
    maxDiscountPercent: 0,
    canIssueCreditNotes: false,
    canOpenCashDrawer: false,
  },
};

export interface OrderItemJson {
  id: string;
  productId: number;
  productName: string;
  station?: ProductStation;
  unitPriceCents: number;
  variantName: string | null;
  modifiersSummary: string[];
  comboSummary?: string[];
  comboProductIds?: number[];
  quantity: number;
  lineTotalCents: number;
  notes: string;
}

export interface ProposedCartItemJson {
  productId: number;
  productName: string;
  variantId?: string;
  variantName?: string;
  modifierOptionIds?: string[];
  modifiersSummary?: string[];
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  notes?: string;
}

export interface ChatMessageJson {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  proposedItems?: ProposedCartItemJson[];
  createdAt: string;
}

export interface PlanLimitsJson {
  maxBranches: number;
  maxTables: number;
  maxProducts: number;
  maxStaffUsers: number;
  monthlyAiRequests: number;
}

export interface PlanFeaturesJson {
  qrMenu: boolean;
  tableRequestsQr: boolean;
  waiterApp: boolean;
  kitchenKds: boolean;
  reservations: boolean;
  cashAndBilling: boolean;
  digitalPayments: boolean;
  thermalPrinting: boolean;
  aiAssistant: boolean;
  multiBranch: boolean;
  variantsAndModifiers: boolean;
  auditAndErrorLogs: boolean;
  aiMenuImporter: boolean;
  qrSelfCheckout: boolean;
  guestFeedbackAndMaps: boolean;
  publicReservations: boolean;
  inventoryAndRecipes: boolean;
  onlineDeliveryStore: boolean;
  automatedMessaging: boolean;
  promotionsAndCoupons: boolean;
  flashOffers: boolean;
  offlineMenuCache: boolean;
  staffPinAntifraud: boolean;
  combosBuilder: boolean;
  discoveryFeed: boolean;
  executivePulse: boolean;
  sibericaBrain: boolean;
}

export interface TenantThemePaletteJson {
  presetId: string;
  accentHex: string;
  accentHoverHex: string;
  sidebarHex: string;
  canvasHex: string;
  surfaceHex: string;
}

export type TenantAiOverrideMode = 'inherit' | 'online' | 'local';

export interface TenantAiOverrideJson {
  mode: TenantAiOverrideMode;
  aiEnabled?: boolean;
  onlineChatModel?: string;
  onlineFallbackModel?: string;
  onlineEmbeddingModel?: string;
  localProvider?: 'ollama' | 'openai_compatible';
  localBaseUrl?: string;
  localChatModel?: string;
  localEmbeddingModel?: string;
  localRequestTimeoutMs?: number;
  updatedByEmail?: string;
  updatedAt?: string;
}

export const DEFAULT_TENANT_THEME_PALETTE_JSON: TenantThemePaletteJson = {
  presetId: 'siberica_navy',
  accentHex: '#0066E6',
  accentHoverHex: '#0052BD',
  sidebarHex: '#061B36',
  canvasHex: '#F3F6FA',
  surfaceHex: '#FFFFFF',
};

export interface DeliveryZoneJson {
  id: string;
  name: string;
  feePesos: number;
  etaMinutes: number;
}

export interface PurchaseOrderItemJson {
  ingredientId: number;
  ingredientName: string;
  unit: 'kg' | 'g' | 'l' | 'ml' | 'un';
  quantityUnits: number;
  unitCostCents: number;
}

export const DEFAULT_PLAN_LIMITS_JSON: PlanLimitsJson = {
  maxBranches: 1,
  maxTables: 40,
  maxProducts: 200,
  maxStaffUsers: 12,
  monthlyAiRequests: 1500,
};

export const DEFAULT_PLAN_FEATURES_JSON: PlanFeaturesJson = {
  qrMenu: true,
  tableRequestsQr: true,
  waiterApp: true,
  kitchenKds: true,
  reservations: true,
  cashAndBilling: true,
  digitalPayments: true,
  thermalPrinting: true,
  aiAssistant: true,
  multiBranch: false,
  variantsAndModifiers: true,
  auditAndErrorLogs: true,
  aiMenuImporter: true,
  qrSelfCheckout: true,
  guestFeedbackAndMaps: true,
  publicReservations: true,
  inventoryAndRecipes: true,
  onlineDeliveryStore: true,
  automatedMessaging: true,
  promotionsAndCoupons: true,
  flashOffers: true,
  offlineMenuCache: true,
  staffPinAntifraud: true,
  combosBuilder: true,
  discoveryFeed: true,
  executivePulse: false,
  sibericaBrain: false,
};

export interface InvoicePaymentPartJson {
  method: 'cash' | 'card' | 'transfer' | 'mercadopago' | 'other';
  amountCents: number;
  reference?: string;
}

export interface CashDenominationJson {
  denominationPesos: number;
  quantity: number;
}

export const saasPlans = pgTable('saas_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // 'Starter' | 'Pro' | 'Enterprise'
  name: text('name').notNull(),
  tagline: text('tagline').notNull().default(''),
  targetAudience: text('target_audience').notNull().default(''),
  monthlyPriceCents: integer('monthly_price_cents').notNull().default(0),
  annualPriceCents: integer('annual_price_cents').notNull().default(0),
  trialDays: integer('trial_days').notNull().default(14),
  isActive: boolean('is_active').notNull().default(true),
  isFeatured: boolean('is_featured').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(1),
  limitsJson: jsonb('limits_json')
    .$type<PlanLimitsJson>()
    .notNull()
    .default(DEFAULT_PLAN_LIMITS_JSON),
  featuresJson: jsonb('features_json')
    .$type<PlanFeaturesJson>()
    .notNull()
    .default(DEFAULT_PLAN_FEATURES_JSON),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const tenants = pgTable('tenants', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  city: text('city').notNull(),
  currency: text('currency').notNull().default('ARS'),
  plan: text('plan').notNull().default('Pro'),
  status: text('status').notNull().default('active'),
  billingCycle: text('billing_cycle').notNull().default('monthly'), // 'monthly' | 'annual'
  subscriptionStatus: text('subscription_status').notNull().default('active'), // 'trialing' | 'active' | 'past_due' | 'cancelled'
  trialEndsAt: timestamp('trial_ends_at'),
  currentPeriodEnd: timestamp('current_period_end'),
  autoRenew: boolean('auto_renew').notNull().default(true),
  billingEmail: text('billing_email').notNull().default(''),
  paymentMethodLabel: text('payment_method_label').notNull().default(''),
  aiUsageMonth: text('ai_usage_month').notNull().default(''),
  aiUsageCount: integer('ai_usage_count').notNull().default(0),
  aiInputTokens: integer('ai_input_tokens').notNull().default(0),
  aiOutputTokens: integer('ai_output_tokens').notNull().default(0),
  aiTotalTokens: integer('ai_total_tokens').notNull().default(0),
  lastLoginAt: timestamp('last_login_at'),
  lastLoginEmail: text('last_login_email').notNull().default(''),
  onboardingStep: integer('onboarding_step').notNull().default(1),
  onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
  aiTone: text('ai_tone')
    .notNull()
    .default('Cordial, claro y preciso con los ingredientes y alérgenos registrados.'),
  mercadoPagoEnabled: boolean('mercado_pago_enabled').notNull().default(false),
  mercadoPagoAccount: text('mercado_pago_account').notNull().default(''),
  mercadoPagoLink: text('mercado_pago_link').notNull().default(''),
  transferAlias: text('transfer_alias').notNull().default(''),
  transferCbu: text('transfer_cbu').notNull().default(''),
  transferBankName: text('transfer_bank_name').notNull().default(''),
  googleMapsReviewUrl: text('google_maps_review_url').notNull().default(''),
  feedbackPromptEnabled: boolean('feedback_prompt_enabled').notNull().default(true),
  mercadoPagoAccessToken: text('mercado_pago_access_token').notNull().default(''),
  mercadoPagoWebhookSecret: text('mercado_pago_webhook_secret').notNull().default(''),
  publicBookingEnabled: boolean('public_booking_enabled').notNull().default(true),
  avgTurnMinutes: integer('avg_turn_minutes').notNull().default(35),
  deliveryEnabled: boolean('delivery_enabled').notNull().default(true),
  pickupEnabled: boolean('pickup_enabled').notNull().default(true),
  deliveryFeeCents: integer('delivery_fee_cents').notNull().default(150000),
  freeDeliveryAboveCents: integer('free_delivery_above_cents').notNull().default(3500000),
  deliveryMinOrderCents: integer('delivery_min_order_cents').notNull().default(800000),
  deliveryEtaMinutes: integer('delivery_eta_minutes').notNull().default(40),
  deliveryZonesJson: jsonb('delivery_zones_json').$type<DeliveryZoneJson[]>().notNull().default([]),
  pedidosYaEnabled: boolean('pedidos_ya_enabled').notNull().default(false),
  rappiEnabled: boolean('rappi_enabled').notNull().default(false),
  aggregatorWebhookSecret: text('aggregator_webhook_secret').notNull().default(''),
  loyaltyEnabled: boolean('loyalty_enabled').notNull().default(true),
  loyaltyPointsPer1000Pesos: integer('loyalty_points_per_1000_pesos').notNull().default(10),
  loyaltyPesosPerPoint: integer('loyalty_pesos_per_point').notNull().default(25),
  whatsappEnabled: boolean('whatsapp_enabled').notNull().default(false),
  whatsappPhoneNumberId: text('whatsapp_phone_number_id').notNull().default(''),
  whatsappAccessToken: text('whatsapp_access_token').notNull().default(''),
  mpPreapprovalId: text('mp_preapproval_id').notNull().default(''),
  printerConfigJson: jsonb('printer_config_json')
    .$type<PrinterConfigJson>()
    .notNull()
    .default(DEFAULT_PRINTER_CONFIG_JSON),
  themePaletteJson: jsonb('theme_palette_json')
    .$type<TenantThemePaletteJson>()
    .notNull()
    .default(DEFAULT_TENANT_THEME_PALETTE_JSON),
  aiOverrideJson: jsonb('ai_override_json').$type<TenantAiOverrideJson | null>().default(null),
  appVersion: text('app_version').notNull().default('1.0.0'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const branches = pgTable(
  'branches',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    address: text('address').notNull(),
    phone: text('phone').notNull().default(''),
    isActive: boolean('is_active').notNull().default(true),
    isOpenNow: boolean('is_open_now').notNull().default(false),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    cuisineTag: text('cuisine_tag').notNull().default('Restaurante'),
    discoveryBio: text('discovery_bio').notNull().default(''),
    coverImageUrl: text('cover_image_url').notNull().default(''),
    flashHappyHourEnabled: boolean('flash_happy_hour_enabled').notNull().default(false),
    flashOccupancyThresholdPct: integer('flash_occupancy_threshold_pct').notNull().default(40),
    flashOfferLabel: text('flash_offer_label').notNull().default('2x1 en pintas y tragos'),
    flashDurationHours: integer('flash_duration_hours').notNull().default(2),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (b) => [index('branches_tenant_idx').on(b.tenantId)],
);

export const diningRooms = pgTable(
  'dining_rooms',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
  },
  (d) => [index('dining_rooms_tenant_branch_idx').on(d.tenantId, d.branchId)],
);

export const tables = pgTable(
  'tables',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    diningRoomId: integer('dining_room_id')
      .references(() => diningRooms.id, { onDelete: 'cascade' })
      .notNull(),
    code: text('code').notNull(),
    seats: integer('seats').notNull().default(4),
    qrToken: text('qr_token').notNull().unique(),
    status: text('status').notNull().default('available'),
    mergedIntoTableId: integer('merged_into_table_id'),
    browsingStartedAt: timestamp('browsing_started_at'),
    sessionStartedAt: timestamp('session_started_at').defaultNow().notNull(),
  },
  (tbl) => [uniqueIndex('tables_tenant_code_idx').on(tbl.tenantId, tbl.code)],
);

export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(1),
  },
  (c) => [index('categories_tenant_sort_idx').on(c.tenantId, c.sortOrder)],
);

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: integer('category_id')
      .references(() => categories.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    priceCents: integer('price_cents').notNull(),
    costCents: integer('cost_cents').notNull().default(0),
    imageUrl: text('image_url').notNull().default(''),
    barcode: text('barcode').notNull().default(''),
    isCombo: boolean('is_combo').notNull().default(false),
    comboGroupsJson: jsonb('combo_groups_json').$type<ComboGroupJson[]>().notNull().default([]),
    isAvailable: boolean('is_available').notNull().default(true),
    ingredientsJson: jsonb('ingredients_json').$type<string[]>().notNull().default([]),
    allergensJson: jsonb('allergens_json').$type<string[]>().notNull().default([]),
    variantsJson: jsonb('variants_json').$type<ProductVariantJson[]>().notNull().default([]),
    modifierGroupsJson: jsonb('modifier_groups_json').$type<ModifierGroupJson[]>().notNull().default([]),
    station: text('station').notNull().default('kitchen'),
    prepMinutes: integer('prep_minutes').notNull().default(15),
    isAiPromoted: boolean('is_ai_promoted').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (p) => [index('products_tenant_cat_idx').on(p.tenantId, p.categoryId)],
);

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull().default(''),
  passwordSalt: text('password_salt').notNull().default(''),
  passwordHash: text('password_hash').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  isGlobalOwner: boolean('is_global_owner').notNull().default(false),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const memberships = pgTable(
  'memberships',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    userUid: text('user_uid').references(() => users.uid, { onDelete: 'set null' }),
    role: text('role').notNull(), // 'restaurant_admin' | 'waiter' | 'kitchen'
    pinSalt: text('pin_salt').notNull().default(''),
    pinHash: text('pin_hash').notNull().default(''),
    permissionsJson: jsonb('permissions_json').$type<Partial<StaffPermissionsJson>>().notNull().default({}),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (m) => [uniqueIndex('memberships_tenant_email_idx').on(m.tenantId, m.email)],
);

export const qrSessions = pgTable(
  'qr_sessions',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    tableId: integer('table_id')
      .references(() => tables.id, { onDelete: 'cascade' })
      .notNull(),
    tableCode: text('table_code').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    isClosed: boolean('is_closed').notNull().default(false),
    messagesJson: jsonb('messages_json').$type<ChatMessageJson[]>().notNull().default([]),
  },
  (q) => [
    index('qr_sessions_tenant_token_idx').on(q.tenantId, q.token),
    index('qr_sessions_tenant_open_idx').on(q.tenantId, q.isClosed, q.expiresAt),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    tableId: integer('table_id')
      .references(() => tables.id, { onDelete: 'cascade' })
      .notNull(),
    tableCode: text('table_code').notNull(),
    qrSessionId: text('qr_session_id')
      .references(() => qrSessions.id, { onDelete: 'cascade' })
      .notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    orderChannel: text('order_channel').notNull().default('dine_in'), // 'dine_in' | 'counter' | 'pickup' | 'delivery' | 'pedidosya' | 'rappi'
    externalChannelOrderId: text('external_channel_order_id').notNull().default(''),
    trackingCode: text('tracking_code').notNull().default(''),
    deliveryAddress: text('delivery_address').notNull().default(''),
    deliveryCustomerName: text('delivery_customer_name').notNull().default(''),
    deliveryCustomerPhone: text('delivery_customer_phone').notNull().default(''),
    deliveryFeeCents: integer('delivery_fee_cents').notNull().default(0),
    discountCents: integer('discount_cents').notNull().default(0),
    promoCode: text('promo_code').notNull().default(''),
    tipCents: integer('tip_cents').notNull().default(0),
    waiterEmail: text('waiter_email').notNull().default(''),
    guestId: integer('guest_id'),
    status: text('status').notNull().default('Received'),
    paymentStatus: text('payment_status').notNull().default('unpaid'), // 'unpaid' | 'paid'
    itemsJson: jsonb('items_json').$type<OrderItemJson[]>().notNull().default([]),
    totalCents: integer('total_cents').notNull(),
    customerNotes: text('customer_notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (ord) => [
    uniqueIndex('orders_tenant_idempotency_idx').on(ord.tenantId, ord.idempotencyKey),
    index('orders_tenant_status_created_idx').on(ord.tenantId, ord.status, ord.createdAt),
    index('orders_tenant_session_idx').on(ord.tenantId, ord.qrSessionId),
    index('orders_tenant_tracking_idx').on(ord.tenantId, ord.trackingCode),
  ],
);

export const tableRequests = pgTable(
  'table_requests',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    tableId: integer('table_id')
      .references(() => tables.id, { onDelete: 'cascade' })
      .notNull(),
    tableCode: text('table_code').notNull(),
    qrSessionId: text('qr_session_id')
      .references(() => qrSessions.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // 'call_waiter' | 'request_bill'
    status: text('status').notNull().default('pending'), // 'pending' | 'resolved'
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at'),
  },
  (r) => [index('table_requests_tenant_status_idx').on(r.tenantId, r.status, r.createdAt)],
);

export const fiscalConfigs = pgTable('fiscal_configs', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  legalName: text('legal_name').notNull().default(''),
  cuit: text('cuit').notNull().default(''),
  taxCondition: text('tax_condition').notNull().default('Responsable Inscripto'),
  pointOfSale: text('point_of_sale').notNull().default('0001'),
  emissionMode: text('emission_mode').notNull().default('electronic_wsfe'), // 'electronic_wsfe' | 'fiscal_controller' | 'internal'
  iibb: text('iibb').notNull().default(''),
  activityStartDate: text('activity_start_date').notNull().default(''),
  defaultVatRate: integer('default_vat_rate').notNull().default(21),
  allowInvoiceWithoutOpenRegister: boolean('allow_invoice_without_open_register')
    .notNull()
    .default(false),
  afipEnvironment: text('afip_environment').notNull().default('homologacion'), // 'homologacion' | 'produccion'
  afipCertificatePem: text('afip_certificate_pem').notNull().default(''),
  afipPrivateKeyPem: text('afip_private_key_pem').notNull().default(''),
  afipWsaaToken: text('afip_wsaa_token').notNull().default(''),
  afipWsaaSign: text('afip_wsaa_sign').notNull().default(''),
  afipWsaaExpiresAt: timestamp('afip_wsaa_expires_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const cashRegisters = pgTable(
  'cash_registers',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    shiftName: text('shift_name').notNull().default('General'),
    blindDrop: boolean('blind_drop').notNull().default(false),
    status: text('status').notNull().default('open'), // 'open' | 'closed'
    openedByEmail: text('opened_by_email').notNull(),
    closedByEmail: text('closed_by_email'),
    openingAmountCents: integer('opening_amount_cents').notNull().default(0),
    expectedCashCents: integer('expected_cash_cents').notNull().default(0),
    declaredCashCents: integer('declared_cash_cents'),
    differenceCents: integer('difference_cents'),
    cardTotalCents: integer('card_total_cents').notNull().default(0),
    digitalTotalCents: integer('digital_total_cents').notNull().default(0),
    tipsTotalCents: integer('tips_total_cents').notNull().default(0),
    discountsTotalCents: integer('discounts_total_cents').notNull().default(0),
    denominationsJson: jsonb('denominations_json').$type<CashDenominationJson[]>().notNull().default([]),
    notes: text('notes').notNull().default(''),
    openedAt: timestamp('opened_at').defaultNow().notNull(),
    closedAt: timestamp('closed_at'),
  },
  (c) => [index('cash_registers_tenant_status_idx').on(c.tenantId, c.status, c.openedAt)],
);

export const cashMovements = pgTable(
  'cash_movements',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    registerId: integer('register_id')
      .references(() => cashRegisters.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // 'income' | 'expense'
    category: text('category').notNull(),
    paymentMethod: text('payment_method').notNull().default('cash'), // 'cash' | 'card' | 'transfer' | 'mercadopago' | 'other'
    amountCents: integer('amount_cents').notNull(),
    description: text('description').notNull(),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (m) => [index('cash_movements_tenant_reg_idx').on(m.tenantId, m.registerId, m.createdAt)],
);

export const invoices = pgTable(
  'invoices',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    registerId: integer('register_id').references(() => cashRegisters.id, { onDelete: 'set null' }),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    relatedInvoiceId: integer('related_invoice_id'),
    tableCode: text('table_code').notNull().default('Mostrador'),
    pointOfSale: text('point_of_sale').notNull().default('0001'),
    invoiceType: text('invoice_type').notNull().default('Ticket X'), // 'Factura A' | 'Factura B' | 'Factura C' | 'Ticket X' | 'Nota de Crédito A' | 'Nota de Crédito B' | 'Nota de Crédito C'
    invoiceNumber: text('invoice_number').notNull(),
    customerName: text('customer_name').notNull().default('Consumidor Final'),
    customerTaxId: text('customer_tax_id').notNull().default(''),
    customerTaxCondition: text('customer_tax_condition').notNull().default('Consumidor Final'),
    paymentMethod: text('payment_method').notNull().default('cash'),
    paymentsJson: jsonb('payments_json').$type<InvoicePaymentPartJson[]>().notNull().default([]),
    subtotalCents: integer('subtotal_cents').notNull(),
    discountCents: integer('discount_cents').notNull().default(0),
    netAmountCents: integer('net_amount_cents').notNull().default(0),
    vatRate: integer('vat_rate').notNull().default(21),
    vatAmountCents: integer('vat_amount_cents').notNull().default(0),
    tipCents: integer('tip_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull(),
    cae: text('cae').notNull().default(''),
    caeDueDate: text('cae_due_date').notNull().default(''),
    status: text('status').notNull().default('issued'), // 'issued' | 'credited'
    paymentStatus: text('payment_status').notNull().default('paid'), // 'paid' | 'pending' | 'refunded'
    notes: text('notes').notNull().default(''),
    issuedByEmail: text('issued_by_email').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (i) => [
    index('invoices_tenant_created_idx').on(i.tenantId, i.createdAt),
    index('invoices_tenant_order_idx').on(i.tenantId, i.orderId),
  ],
);

export const fiscalClosures = pgTable(
  'fiscal_closures',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    registerId: integer('register_id').references(() => cashRegisters.id, { onDelete: 'set null' }),
    closureType: text('closure_type').notNull().default('Z'), // 'X' | 'Z'
    zNumber: integer('z_number').notNull(),
    pointOfSale: text('point_of_sale').notNull().default('0001'),
    fromInvoiceNumber: text('from_invoice_number').notNull().default('-'),
    toInvoiceNumber: text('to_invoice_number').notNull().default('-'),
    invoicesCount: integer('invoices_count').notNull().default(0),
    creditNotesCount: integer('credit_notes_count').notNull().default(0),
    netCents: integer('net_cents').notNull().default(0),
    vatCents: integer('vat_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull().default(0),
    cashCents: integer('cash_cents').notNull().default(0),
    cardCents: integer('card_cents').notNull().default(0),
    digitalCents: integer('digital_cents').notNull().default(0),
    tipsCents: integer('tips_cents').notNull().default(0),
    issuedByEmail: text('issued_by_email').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (f) => [index('fiscal_closures_tenant_created_idx').on(f.tenantId, f.createdAt)],
);

export const reservations = pgTable(
  'reservations',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    tableId: integer('table_id')
      .references(() => tables.id, { onDelete: 'cascade' })
      .notNull(),
    tableCode: text('table_code').notNull(),
    customerName: text('customer_name').notNull(),
    customerPhone: text('customer_phone').notNull().default(''),
    partySize: integer('party_size').notNull().default(2),
    reservedFor: timestamp('reserved_for').notNull(),
    status: text('status').notNull().default('confirmed'), // 'confirmed' | 'seated' | 'cancelled' | 'completed'
    notes: text('notes').notNull().default(''),
    whatsappReminderSentAt: timestamp('whatsapp_reminder_sent_at'),
    createdByEmail: text('created_by_email').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (r) => [index('reservations_tenant_date_idx').on(r.tenantId, r.reservedFor, r.status)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    actorUid: text('actor_uid').notNull(),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: text('details').notNull(),
    timestamp: timestamp('timestamp').defaultNow().notNull(),
  },
  (a) => [
    index('audit_logs_tenant_ts_idx').on(a.tenantId, a.timestamp),
    index('audit_logs_action_ts_idx').on(a.action, a.timestamp),
  ],
);

export const ragKnowledgeChunks = pgTable(
  'rag_knowledge_chunks',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    entityType: text('entity_type').notNull(), // 'product' | 'admin_kpi' | 'admin_dish_perf' | 'admin_category_perf' | 'admin_peak_ops'
    entityId: text('entity_id').notNull(),
    contentText: text('content_text').notNull(),
    contentHash: text('content_hash').notNull(),
    embeddingJson: jsonb('embedding_json').$type<number[]>().notNull().default([]),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('rag_chunks_tenant_entity_idx').on(t.tenantId, t.entityType, t.entityId),
  ],
);

export const errorReports = pgTable(
  'error_reports',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    tenantName: text('tenant_name').notNull().default('Plataforma Global'),
    sourceApp: text('source_app').notNull().default('portal'), // 'admin' | 'waiter' | 'kitchen' | 'qr' | 'owner' | 'portal' | 'backend'
    severity: text('severity').notNull().default('error'), // 'error' | 'console_error' | 'unhandled_exception' | 'api_error'
    message: text('message').notNull(),
    stackTrace: text('stack_trace').notNull().default(''),
    urlPath: text('url_path').notNull().default('/'),
    reporterEmail: text('reporter_email').notNull().default('anonymous'),
    userNotes: text('user_notes').notNull().default(''),
    status: text('status').notNull().default('new'), // 'new' | 'acknowledged' | 'resolved'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at'),
  },
  (e) => [index('error_reports_tenant_status_idx').on(e.tenantId, e.status, e.createdAt)],
);

export const saasSettings = pgTable('saas_settings', {
  id: serial('id').primaryKey(),
  brandName: text('brand_name').notNull().default('SIBERICA'),
  supportEmail: text('support_email').notNull().default(''),
  defaultCurrency: text('default_currency').notNull().default('ARS'),
  defaultVatRate: integer('default_vat_rate').notNull().default(21),
  defaultPrepMinutes: integer('default_prep_minutes').notNull().default(15),
  qrSessionTtlHours: integer('qr_session_ttl_hours').notNull().default(12),
  reservationBlockMinutes: integer('reservation_block_minutes').notNull().default(90),
  maxOrderItemsPerSubmit: integer('max_order_items_per_submit').notNull().default(30),
  maintenanceMode: boolean('maintenance_mode').notNull().default(false),
  maintenanceMessage: text('maintenance_message')
    .notNull()
    .default('Sistema en mantenimiento programado. Volvemos en instantes.'),
  errorCaptureConsoleEnabled: boolean('error_capture_console_enabled').notNull().default(true),
  auditRetentionDays: integer('audit_retention_days').notNull().default(90),
  aiEnabled: boolean('ai_enabled').notNull().default(true),
  aiMode: text('ai_mode').notNull().default('online'), // 'online' | 'local'
  onlineChatModel: text('online_chat_model').notNull().default('gemini-4-hydrogen'),
  onlineFallbackModel: text('online_fallback_model').notNull().default('gemini-3.1-flash-lite'),
  onlineEmbeddingModel: text('online_embedding_model').notNull().default('gemini-embedding-2'),
  localProvider: text('local_provider').notNull().default('ollama'), // 'ollama' | 'openai_compatible'
  localBaseUrl: text('local_base_url').notNull().default('http://127.0.0.1:11434'),
  localChatModel: text('local_chat_model').notNull().default('qwen3.5:9b'),
  localEmbeddingModel: text('local_embedding_model').notNull().default('qwen3.5:9b'),
  localRequestTimeoutMs: integer('local_request_timeout_ms').notNull().default(180000),
  ragTopKQr: integer('rag_top_k_qr').notNull().default(6),
  ragTopKAdmin: integer('rag_top_k_admin').notNull().default(7),
  smtpHost: text('smtp_host').notNull().default(''),
  smtpPort: integer('smtp_port').notNull().default(587),
  smtpSecure: boolean('smtp_secure').notNull().default(false),
  smtpUser: text('smtp_user').notNull().default(''),
  smtpPass: text('smtp_pass').notNull().default(''),
  smtpFromEmail: text('smtp_from_email').notNull().default(''),
  smtpReplyTo: text('smtp_reply_to').notNull().default(''),
  whatsappPhoneNumberId: text('whatsapp_phone_number_id').notNull().default(''),
  whatsappAccessToken: text('whatsapp_access_token').notNull().default(''),
  saasMpPublicKey: text('saas_mp_public_key').notNull().default(''),
  saasMpAccessToken: text('saas_mp_access_token').notNull().default(''),
  saasMpWebhookSecret: text('saas_mp_webhook_secret').notNull().default(''),
  autoBillingEnabled: boolean('auto_billing_enabled').notNull().default(true),
  lastBillingRunAt: timestamp('last_billing_run_at'),
  lastPurgeRunAt: timestamp('last_purge_run_at'),
  systemVersion: text('system_version').notNull().default('1.0.0'),
  systemVersionNotes: text('system_version_notes').notNull().default(''),
  systemVersionUpdatedAt: timestamp('system_version_updated_at').defaultNow().notNull(),
  updatedByEmail: text('updated_by_email').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const passwordResetCodes = pgTable(
  'password_reset_codes',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    createdByEmail: text('created_by_email').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (p) => [index('password_reset_email_exp_idx').on(p.email, p.expiresAt)],
);

export interface PendingOnboardingPayloadJson {
  restaurantName: string;
  city: string;
  branchName: string;
  branchAddress: string;
  cuit?: string;
  phone: string;
  adminName: string;
  adminEmail: string;
  passwordSalt: string;
  passwordHash: string;
  planCode: string;
  billingCycle: 'monthly' | 'annual';
  startMode: 'trial' | 'pay_now';
  paymentGateway?: 'mercadopago_saas' | 'card_recurring' | 'transfer';
  cardLast4?: string;
}

export const onboardingVerifications = pgTable(
  'onboarding_verifications',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull(),
    codeHash: text('code_hash').notNull(),
    payloadJson: jsonb('payload_json').$type<PendingOnboardingPayloadJson>().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (o) => [index('onboarding_verif_email_exp_idx').on(o.email, o.expiresAt)],
);

export const subscriptionInvoices = pgTable(
  'subscription_invoices',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    planCode: text('plan_code').notNull(),
    billingCycle: text('billing_cycle').notNull().default('monthly'), // 'monthly' | 'annual'
    amountCents: integer('amount_cents').notNull().default(0),
    currency: text('currency').notNull().default('ARS'),
    status: text('status').notNull().default('paid'), // 'paid' | 'pending' | 'failed' | 'refunded'
    paymentGateway: text('payment_gateway').notNull().default('card_recurring'), // 'trial' | 'card_recurring' | 'mercadopago_saas' | 'transfer' | 'owner_manual'
    externalReference: text('external_reference').notNull().default(''),
    periodStart: timestamp('period_start').notNull(),
    periodEnd: timestamp('period_end').notNull(),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (s) => [index('sub_invoices_tenant_created_idx').on(s.tenantId, s.createdAt)],
);

export const planChangeRequests = pgTable(
  'plan_change_requests',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    tenantName: text('tenant_name').notNull(),
    currentPlanCode: text('current_plan_code').notNull(),
    requestedPlanCode: text('requested_plan_code').notNull(),
    billingCycle: text('billing_cycle').notNull().default('monthly'), // 'monthly' | 'annual'
    paymentGateway: text('payment_gateway').notNull().default('card_recurring'),
    cardLast4: text('card_last4').notNull().default(''),
    billingEmail: text('billing_email').notNull(),
    autoRenew: boolean('auto_renew').notNull().default(true),
    requestedByEmail: text('requested_by_email').notNull(),
    notes: text('notes').notNull().default(''),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected' | 'cancelled'
    reviewedByEmail: text('reviewed_by_email').notNull().default(''),
    reviewNotes: text('review_notes').notNull().default(''),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (p) => [index('plan_change_tenant_status_idx').on(p.tenantId, p.status, p.createdAt)],
);

export const saasLeads = pgTable('saas_leads', {
  id: serial('id').primaryKey(),
  restaurantName: text('restaurant_name').notNull(),
  contactName: text('contact_name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull().default(''),
  city: text('city').notNull().default(''),
  planInterest: text('plan_interest').notNull().default('Pro'),
  tablesCountEstimate: integer('tables_count_estimate').notNull().default(15),
  notes: text('notes').notNull().default(''),
  status: text('status').notNull().default('new'), // 'new' | 'contacted' | 'converted'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const qrPaymentIntents = pgTable(
  'qr_payment_intents',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    qrSessionId: text('qr_session_id')
      .references(() => qrSessions.id, { onDelete: 'cascade' })
      .notNull(),
    tableId: integer('table_id')
      .references(() => tables.id, { onDelete: 'cascade' })
      .notNull(),
    tableCode: text('table_code').notNull(),
    mode: text('mode').notNull().default('full'), // 'full' | 'split_equal' | 'selected_items'
    splitPeopleCount: integer('split_people_count').notNull().default(1),
    orderIdsJson: jsonb('order_ids_json').$type<number[]>().notNull().default([]),
    itemKeysJson: jsonb('item_keys_json').$type<string[]>().notNull().default([]),
    amountCents: integer('amount_cents').notNull(),
    tipCents: integer('tip_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull(),
    currency: text('currency').notNull().default('ARS'),
    provider: text('provider').notNull().default('mercadopago'), // 'mercadopago' | 'mercadopago_simulated'
    externalPreferenceId: text('external_preference_id').notNull().default(''),
    externalPaymentId: text('external_payment_id').notNull().default(''),
    checkoutUrl: text('checkout_url').notNull().default(''),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected' | 'cancelled'
    idempotencyKey: text('idempotency_key').notNull(),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (tbl) => [
    uniqueIndex('qr_payment_intents_tenant_idem_idx').on(tbl.tenantId, tbl.idempotencyKey),
    index('qr_payment_intents_session_status_idx').on(tbl.tenantId, tbl.qrSessionId, tbl.status),
  ],
);

export const guestFeedbacks = pgTable(
  'guest_feedbacks',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    tableId: integer('table_id').references(() => tables.id, { onDelete: 'set null' }),
    tableCode: text('table_code').notNull(),
    qrSessionId: text('qr_session_id')
      .references(() => qrSessions.id, { onDelete: 'cascade' })
      .notNull(),
    rating: integer('rating').notNull(),
    comment: text('comment').notNull().default(''),
    guestName: text('guest_name').notNull().default(''),
    guestContact: text('guest_contact').notNull().default(''),
    routedTo: text('routed_to').notNull().default('google_maps'), // 'google_maps' | 'private_alert'
    status: text('status').notNull().default('new'), // 'new' | 'acknowledged' | 'resolved'
    staffNotes: text('staff_notes').notNull().default(''),
    resolvedByEmail: text('resolved_by_email').notNull().default(''),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (tbl) => [
    uniqueIndex('guest_feedbacks_session_idx').on(tbl.qrSessionId),
    index('guest_feedbacks_tenant_created_idx').on(tbl.tenantId, tbl.createdAt),
  ],
);

export const waitlistEntries = pgTable(
  'waitlist_entries',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    trackingToken: text('tracking_token').notNull().unique(),
    customerName: text('customer_name').notNull(),
    customerPhone: text('customer_phone').notNull().default(''),
    partySize: integer('party_size').notNull().default(2),
    notes: text('notes').notNull().default(''),
    status: text('status').notNull().default('waiting'), // 'waiting' | 'notified' | 'seated' | 'cancelled' | 'no_show'
    assignedTableId: integer('assigned_table_id').references(() => tables.id, { onDelete: 'set null' }),
    assignedTableCode: text('assigned_table_code').notNull().default(''),
    estimatedWaitMinutes: integer('estimated_wait_minutes').notNull().default(15),
    notifiedAt: timestamp('notified_at'),
    seatedAt: timestamp('seated_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (w) => [index('waitlist_tenant_status_idx').on(w.tenantId, w.status, w.createdAt)],
);

export const ingredients = pgTable(
  'ingredients',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    unit: text('unit').notNull().default('kg'), // 'kg' | 'g' | 'l' | 'ml' | 'un'
    currentStockMilli: integer('current_stock_milli').notNull().default(0),
    minStockMilli: integer('min_stock_milli').notNull().default(0),
    costPerUnitCents: integer('cost_per_unit_cents').notNull().default(0),
    previousCostPerUnitCents: integer('previous_cost_per_unit_cents').notNull().default(0),
    lastSupplier: text('last_supplier').notNull().default(''),
    lastPurchaseAt: timestamp('last_purchase_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (i) => [index('ingredients_tenant_name_idx').on(i.tenantId, i.name)],
);

export const productRecipes = pgTable(
  'product_recipes',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    ingredientId: integer('ingredient_id')
      .references(() => ingredients.id, { onDelete: 'cascade' })
      .notNull(),
    quantityMilli: integer('quantity_milli').notNull(),
  },
  (tbl) => [uniqueIndex('product_recipes_prod_ing_idx').on(tbl.productId, tbl.ingredientId)],
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    ingredientId: integer('ingredient_id')
      .references(() => ingredients.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // 'purchase' | 'order_deduction' | 'order_restore' | 'waste' | 'adjustment'
    deltaMilli: integer('delta_milli').notNull(),
    unitCostCents: integer('unit_cost_cents').notNull().default(0),
    totalCostCents: integer('total_cost_cents').notNull().default(0),
    supplierName: text('supplier_name').notNull().default(''),
    notes: text('notes').notNull().default(''),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default('system'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (s) => [index('stock_movements_tenant_ing_idx').on(s.tenantId, s.ingredientId, s.createdAt)],
);

export const guestProfiles = pgTable(
  'guest_profiles',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    phone: text('phone').notNull().default(''),
    email: text('email').notNull().default(''),
    loyaltyPoints: integer('loyalty_points').notNull().default(0),
    totalSpentCents: integer('total_spent_cents').notNull().default(0),
    visitsCount: integer('visits_count').notNull().default(0),
    lastVisitAt: timestamp('last_visit_at'),
    favoriteDishesJson: jsonb('favorite_dishes_json').$type<string[]>().notNull().default([]),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (g) => [index('guest_profiles_tenant_phone_idx').on(g.tenantId, g.phone)],
);

export const promotions = pgTable(
  'promotions',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    code: text('code').notNull().default(''),
    type: text('type').notNull().default('percent_discount'), // 'percent_discount' | 'fixed_discount' | 'happy_hour_2x1' | 'free_delivery'
    value: integer('value').notNull().default(10),
    minOrderCents: integer('min_order_cents').notNull().default(0),
    daysOfWeekJson: jsonb('days_of_week_json').$type<number[]>().notNull().default([0, 1, 2, 3, 4, 5, 6]),
    startHour: integer('start_hour').notNull().default(0),
    endHour: integer('end_hour').notNull().default(23),
    channel: text('channel').notNull().default('all'), // 'all' | 'dine_in' | 'delivery'
    isActive: boolean('is_active').notNull().default(true),
    usageCount: integer('usage_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (p) => [index('promotions_tenant_active_idx').on(p.tenantId, p.isActive)],
);

export const flashOffers = pgTable(
  'flash_offers',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id').references(() => branches.id, { onDelete: 'cascade' }),
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    discountType: text('discount_type').notNull().default('percent'), // 'percent' | 'fixed_price' | 'two_for_one'
    discountPercent: integer('discount_percent').notNull().default(20),
    originalPriceCents: integer('original_price_cents').notNull().default(0),
    flashPriceCents: integer('flash_price_cents').notNull().default(0),
    totalUnits: integer('total_units'),
    claimedUnits: integer('claimed_units').notNull().default(0),
    channel: text('channel').notNull().default('all'), // 'all' | 'dine_in' | 'delivery'
    startsAt: timestamp('starts_at').defaultNow().notNull(),
    endsAt: timestamp('ends_at').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdByEmail: text('created_by_email').notNull().default('system'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (f) => [
    index('flash_offers_tenant_active_ends_idx').on(f.tenantId, f.isActive, f.endsAt),
  ],
);

export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  taxId: text('tax_id').notNull().default(''),
  contactName: text('contact_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  paymentTerms: text('payment_terms').notNull().default('Contado / 15 días'),
  notes: text('notes').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const purchaseOrders = pgTable('purchase_orders', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id, { onDelete: 'cascade' })
    .notNull(),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id, { onDelete: 'cascade' })
    .notNull(),
  supplierName: text('supplier_name').notNull(),
  status: text('status').notNull().default('draft'), // 'draft' | 'sent' | 'received' | 'cancelled'
  itemsJson: jsonb('items_json').$type<PurchaseOrderItemJson[]>().notNull().default([]),
  totalCents: integer('total_cents').notNull().default(0),
  invoiceNumber: text('invoice_number').notNull().default(''),
  notes: text('notes').notNull().default(''),
  expectedDate: text('expected_date').notNull().default(''),
  receivedAt: timestamp('received_at'),
  createdByEmail: text('created_by_email').notNull().default('system'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const staffShifts = pgTable('staff_shifts', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id, { onDelete: 'cascade' })
    .notNull(),
  branchId: integer('branch_id')
    .references(() => branches.id, { onDelete: 'cascade' })
    .notNull(),
  userEmail: text('user_email').notNull(),
  userName: text('user_name').notNull().default(''),
  role: text('role').notNull().default('waiter'),
  status: text('status').notNull().default('open'), // 'open' | 'closed'
  openedAt: timestamp('opened_at').defaultNow().notNull(),
  closedAt: timestamp('closed_at'),
  tipsCashCents: integer('tips_cash_cents').notNull().default(0),
  tipsDigitalCents: integer('tips_digital_cents').notNull().default(0),
  ordersCount: integer('orders_count').notNull().default(0),
  salesCents: integer('sales_cents').notNull().default(0),
  notes: text('notes').notNull().default(''),
});

export const messageDeliveries = pgTable(
  'message_deliveries',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(), // 'email' | 'whatsapp'
    recipient: text('recipient').notNull(),
    subject: text('subject').notNull().default(''),
    body: text('body').notNull(),
    eventType: text('event_type').notNull().default('general'),
    status: text('status').notNull().default('simulated'), // 'sent' | 'simulated' | 'failed'
    providerMessageId: text('provider_message_id').notNull().default(''),
    errorMessage: text('error_message').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (m) => [index('message_deliveries_tenant_created_idx').on(m.tenantId, m.createdAt)],
);

export const aiUsageLogs = pgTable(
  'ai_usage_logs',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    feature: text('feature').notNull(), // 'diner_assistant' | 'admin_insights' | 'admin_copilot' | 'menu_importer' | 'menu_engineering' | 'rag_embedding'
    mode: text('mode').notNull().default('online'), // 'online' | 'local'
    model: text('model').notNull().default(''),
    promptTokens: integer('prompt_tokens').notNull().default(0),
    completionTokens: integer('completion_tokens').notNull().default(0),
    totalTokens: integer('total_tokens').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (a) => [index('ai_usage_logs_tenant_created_idx').on(a.tenantId, a.createdAt)],
);

export const dinerUsers = pgTable('diner_users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  authProvider: text('auth_provider').notNull().default('local'), // 'local' | 'google' | 'both'
  googleSub: text('google_sub').unique(),
  passwordSalt: text('password_salt').notNull().default(''),
  passwordHash: text('password_hash').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const dinerSavedItems = pgTable(
  'diner_saved_items',
  {
    id: serial('id').primaryKey(),
    dinerUserId: integer('diner_user_id')
      .references(() => dinerUsers.id, { onDelete: 'cascade' })
      .notNull(),
    itemType: text('item_type').notNull().default('restaurant'), // 'restaurant' | 'dish'
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    branchId: integer('branch_id')
      .references(() => branches.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    venueName: text('venue_name').notNull(),
    venueSlug: text('venue_slug').notNull(),
    branchName: text('branch_name').notNull().default(''),
    city: text('city').notNull().default(''),
    address: text('address').notNull().default(''),
    cuisineTag: text('cuisine_tag').notNull().default('Restaurante'),
    itemTitle: text('item_title').notNull().default(''),
    itemPriceCents: integer('item_price_cents'),
    itemImageUrl: text('item_image_url').notNull().default(''),
    note: text('note').notNull().default(''),
    shareCode: text('share_code').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (s) => [
    index('diner_saved_user_created_idx').on(s.dinerUserId, s.createdAt),
    index('diner_saved_user_branch_prod_idx').on(s.dinerUserId, s.branchId, s.productId),
  ],
);

export const brainConfigs = pgTable('brain_configs', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => tenants.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  enabled: boolean('enabled').notNull().default(false),
  autonomyMode: text('autonomy_mode').notNull().default('autopilot'),
  qrAutoOccupancyEnabled: boolean('qr_auto_occupancy_enabled').notNull().default(true),
  qrBrowsingTimeoutMinutes: integer('qr_browsing_timeout_minutes').notNull().default(12),
  qrAutoReleasePaidMinutes: integer('qr_auto_release_paid_minutes').notNull().default(10),
  kdsShieldEnabled: boolean('kds_shield_enabled').notNull().default(true),
  kdsWarningThresholdOrders: integer('kds_warning_threshold_orders').notNull().default(8),
  kdsCriticalThresholdOrders: integer('kds_critical_threshold_orders').notNull().default(15),
  kdsWarningExtraMinutes: integer('kds_warning_extra_minutes').notNull().default(20),
  kdsPauseDeliveryOnCritical: boolean('kds_pause_delivery_on_critical').notNull().default(false),
  kdsCurrentLoadCount: integer('kds_current_load_count').notNull().default(0),
  kdsShieldLevel: text('kds_shield_level').notNull().default('normal'),
  kdsAppliedExtraMinutes: integer('kds_applied_extra_minutes').notNull().default(0),
  kdsAutoPausedDelivery: boolean('kds_auto_paused_delivery').notNull().default(false),
  marginShieldEnabled: boolean('margin_shield_enabled').notNull().default(true),
  minTargetMarginPct: integer('min_target_margin_pct').notNull().default(35),
  marginAutoAdjustPrices: boolean('margin_auto_adjust_prices').notNull().default(false),
  priceRoundingStepPesos: integer('price_rounding_step_pesos').notNull().default(100),
  autoFlashAntiWasteEnabled: boolean('auto_flash_anti_waste_enabled').notNull().default(true),
  autoFlashOccupancyMaxPct: integer('auto_flash_occupancy_max_pct').notNull().default(35),
  autoFlashMinProtectedMarginPct: integer('auto_flash_min_protected_margin_pct').notNull().default(20),
  autoFlashDurationMinutes: integer('auto_flash_duration_minutes').notNull().default(60),
  autoFlashMaxDiscountPct: integer('auto_flash_max_discount_pct').notNull().default(40),
  lastEvaluatedAt: timestamp('last_evaluated_at'),
  updatedByEmail: text('updated_by_email').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const brainDecisions = pgTable(
  'brain_decisions',
  {
    id: serial('id').primaryKey(),
    tenantId: integer('tenant_id')
      .references(() => tenants.id, { onDelete: 'cascade' })
      .notNull(),
    pillar: text('pillar').notNull(),
    actionType: text('action_type').notNull(),
    title: text('title').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('executed'),
    entityType: text('entity_type').notNull().default(''),
    entityId: text('entity_id').notNull().default(''),
    impactLabel: text('impact_label').notNull().default(''),
    undoPayloadJson: jsonb('undo_payload_json').$type<Record<string, unknown> | null>().default(null),
    revertedByEmail: text('reverted_by_email').notNull().default(''),
    revertedAt: timestamp('reverted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (b) => [
    index('brain_decisions_tenant_created_idx').on(b.tenantId, b.createdAt),
    index('brain_decisions_tenant_pillar_status_idx').on(b.tenantId, b.pillar, b.status),
  ],
);

// Relations
export const tenantsRelations = relations(tenants, ({ many }) => ({
  branches: many(branches),
  diningRooms: many(diningRooms),
  tables: many(tables),
  categories: many(categories),
  products: many(products),
  memberships: many(memberships),
  orders: many(orders),
  tableRequests: many(tableRequests),
  reservations: many(reservations),
  cashRegisters: many(cashRegisters),
  cashMovements: many(cashMovements),
  invoices: many(invoices),
}));

export const branchesRelations = relations(branches, ({ one, many }) => ({
  tenant: one(tenants, { fields: [branches.tenantId], references: [tenants.id] }),
  diningRooms: many(diningRooms),
  tables: many(tables),
}));

export const diningRoomsRelations = relations(diningRooms, ({ one, many }) => ({
  tenant: one(tenants, { fields: [diningRooms.tenantId], references: [tenants.id] }),
  branch: one(branches, { fields: [diningRooms.branchId], references: [branches.id] }),
  tables: many(tables),
}));

export const tablesRelations = relations(tables, ({ one }) => ({
  tenant: one(tenants, { fields: [tables.tenantId], references: [tenants.id] }),
  branch: one(branches, { fields: [tables.branchId], references: [branches.id] }),
  diningRoom: one(diningRooms, { fields: [tables.diningRoomId], references: [diningRooms.id] }),
}));

export const categoriesRelations = relations(categories, ({ one, many }) => ({
  tenant: one(tenants, { fields: [categories.tenantId], references: [tenants.id] }),
  products: many(products),
}));

export const productsRelations = relations(products, ({ one }) => ({
  tenant: one(tenants, { fields: [products.tenantId], references: [tenants.id] }),
  category: one(categories, { fields: [products.categoryId], references: [categories.id] }),
}));

export const membershipsRelations = relations(memberships, ({ one }) => ({
  tenant: one(tenants, { fields: [memberships.tenantId], references: [tenants.id] }),
  user: one(users, { fields: [memberships.userUid], references: [users.uid] }),
}));

export const ordersRelations = relations(orders, ({ one }) => ({
  tenant: one(tenants, { fields: [orders.tenantId], references: [tenants.id] }),
  table: one(tables, { fields: [orders.tableId], references: [tables.id] }),
  qrSession: one(qrSessions, { fields: [orders.qrSessionId], references: [qrSessions.id] }),
}));
