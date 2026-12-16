export type TenantStatus = 'active' | 'suspended';
export type TenantPlan = 'Starter' | 'Pro' | 'Enterprise' | string;
export type BillingCycle = 'monthly' | 'annual';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'cancelled';

export interface PlanLimits {
  maxBranches: number;
  maxTables: number;
  maxProducts: number;
  maxStaffUsers: number;
  monthlyAiRequests: number;
}

export interface PlanFeatures {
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

export interface SaasPlanRecord {
  id: number;
  code: string;
  name: string;
  tagline: string;
  targetAudience: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  trialDays: number;
  isActive: boolean;
  isFeatured: boolean;
  sortOrder: number;
  limitsJson: PlanLimits;
  featuresJson: PlanFeatures;
  updatedAt: string;
}

export interface TenantUsageStats {
  branchesCount: number;
  tablesCount: number;
  productsCount: number;
  staffUsersCount: number;
  aiUsageMonth: string;
  aiUsageCount: number;
}

export interface TenantEntitlements {
  plan: SaasPlanRecord;
  subscriptionStatus: SubscriptionStatus;
  billingCycle: BillingCycle;
  isSubscriptionBlocked: boolean;
  blockReason: string | null;
  daysLeftInTrial: number | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  autoRenew: boolean;
  paymentMethodLabel: string;
  billingEmail: string;
  usage: TenantUsageStats;
  onboardingStep: number;
  onboardingCompleted: boolean;
  onboardingChecks: {
    hasMenuItems: boolean;
    hasQrTables: boolean;
    hasTestedQrOrder: boolean;
  };
  appVersion?: string;
  systemVersion?: string;
  systemVersionNotes?: string;
  systemVersionUpdatedAt?: string;
}

export interface SubscriptionInvoiceRecord {
  id: number;
  tenantId: number;
  tenantName?: string;
  planCode: string;
  billingCycle: BillingCycle;
  amountCents: number;
  currency: string;
  status: 'paid' | 'pending' | 'failed' | 'refunded';
  paymentGateway: string;
  externalReference: string;
  periodStart: string;
  periodEnd: string;
  paidAt: string | null;
  createdAt: string;
}

export type PlanChangeRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface PlanChangeRequestRecord {
  id: number;
  tenantId: number;
  tenantName: string;
  currentPlanCode: string;
  requestedPlanCode: string;
  billingCycle: BillingCycle;
  paymentGateway: 'card_recurring' | 'mercadopago_saas' | 'transfer';
  cardLast4: string;
  billingEmail: string;
  autoRenew: boolean;
  requestedByEmail: string;
  notes: string;
  status: PlanChangeRequestStatus;
  reviewedByEmail: string;
  reviewNotes: string;
  reviewedAt: string | null;
  createdAt: string;
}

export interface SaasLeadRecord {
  id: number;
  restaurantName: string;
  contactName: string;
  email: string;
  phone: string;
  city: string;
  planInterest: string;
  tablesCountEstimate: number;
  notes: string;
  status: 'new' | 'contacted' | 'converted';
  createdAt: string;
}

export type PlanFeatureCategory =
  | 'Operación QR & Salón'
  | 'Cobros, Caja & Fiscal'
  | 'Stock & Inventario'
  | 'Reputación & Crecimiento'
  | 'Inteligencia Artificial'
  | 'Infraestructura & Seguridad';

export const PLAN_FEATURE_LABELS: Array<{
  key: keyof PlanFeatures;
  label: string;
  description: string;
  category: PlanFeatureCategory;
  importance: 'Esencial' | 'Operativo' | 'Crecimiento' | 'Estratégico';
}> = [
  {
    key: 'qrMenu',
    label: 'Carta Digital QR en Mesa',
    description: 'Menú móvil en tiempo real y envío de pedidos desde la mesa.',
    category: 'Operación QR & Salón',
    importance: 'Esencial',
  },
  {
    key: 'tableRequestsQr',
    label: 'Llamar Mozo & Pedir Cuenta desde QR',
    description: 'Botones de atención en salón desde el celular del comensal.',
    category: 'Operación QR & Salón',
    importance: 'Esencial',
  },
  {
    key: 'variantsAndModifiers',
    label: 'Variantes y Modificadores de Platos',
    description: 'Tamaños, puntos de cocción, guarniciones y extras con recargo.',
    category: 'Operación QR & Salón',
    importance: 'Operativo',
  },
  {
    key: 'combosBuilder',
    label: 'Combos Armables',
    description: 'Armá combos con grupos seleccionables y descuento automático de stock por unidad de cada componente.',
    category: 'Operación QR & Salón',
    importance: 'Operativo',
  },
  {
    key: 'waiterApp',
    label: 'App Mozos & Salón (/waiter)',
    description: 'Gestión de mesas, pedidos manuales, mostrador, mover/unir mesas.',
    category: 'Operación QR & Salón',
    importance: 'Operativo',
  },
  {
    key: 'kitchenKds',
    label: 'Monitor de Cocina y Barra (/kitchen)',
    description: 'Cola de comandas en vivo con cronómetro, alertas sonoras y estados.',
    category: 'Operación QR & Salón',
    importance: 'Operativo',
  },
  {
    key: 'thermalPrinting',
    label: 'Impresión Térmica de Comandas',
    description: 'Comandas 58/80mm por sector Cocina/Barra por USB o red del local.',
    category: 'Operación QR & Salón',
    importance: 'Operativo',
  },
  {
    key: 'reservations',
    label: 'Gestión de Reservas en Salón',
    description: 'Agenda interna de reservas, asignación y bloqueo automático de mesas.',
    category: 'Operación QR & Salón',
    importance: 'Operativo',
  },
  {
    key: 'cashAndBilling',
    label: 'Caja Registradora & Facturación ARCA/AFIP',
    description: 'Apertura/arqueo, cobro dividido, Factura A/B/C electrónica con certificados ARCA (.crt/.key) o Ticket X, cierres X/Z y Libro IVA.',
    category: 'Cobros, Caja & Fiscal',
    importance: 'Operativo',
  },
  {
    key: 'digitalPayments',
    label: 'Medios de Pago Digitales en Mesa',
    description: 'Link de Mercado Pago y Alias/CBU visibles al comensal al pedir la cuenta.',
    category: 'Cobros, Caja & Fiscal',
    importance: 'Operativo',
  },
  {
    key: 'qrSelfCheckout',
    label: 'Checkout QR Autogestionado (Cobro Automático Mercado Pago)',
    description: 'El comensal paga cuenta entera, dividida o por ítems directo desde /qr con acreditación automática.',
    category: 'Cobros, Caja & Fiscal',
    importance: 'Crecimiento',
  },
  {
    key: 'inventoryAndRecipes',
    label: 'Control de Stock por Unidad & Agotado Automático',
    description: 'Stock por unidad (bebidas, botellas, postres, hamburguesas) con alerta de mínimo, descuento automático al vender y pausa en carta al llegar a 0.',
    category: 'Stock & Inventario',
    importance: 'Operativo',
  },
  {
    key: 'publicReservations',
    label: 'Reservas Online Públicas (/reservar)',
    description: 'Link público de reservas online para tus clientes conectado al mapa de mesas.',
    category: 'Reputación & Crecimiento',
    importance: 'Crecimiento',
  },
  {
    key: 'guestFeedbackAndMaps',
    label: 'Encuesta Relámpago 1★–5★ + Reseñas Google Maps',
    description: '4–5★ invita a reseñar en Google Maps; 1–3★ dispara alerta privada urgente al encargado.',
    category: 'Reputación & Crecimiento',
    importance: 'Crecimiento',
  },
  {
    key: 'discoveryFeed',
    label: 'Vidriera GPS "SIBERICA Go" (/go)',
    description: 'Opcional para mostrar tu local en el feed público por geolocalización con horarios, ofertas y mesas libres.',
    category: 'Reputación & Crecimiento',
    importance: 'Crecimiento',
  },
  {
    key: 'aiMenuImporter',
    label: 'Importador de Carta por Foto, PDF o Planilla con IA',
    description: 'Digitalizá tu menú impreso o planilla en 30 segundos al registrarte o desde Admin.',
    category: 'Inteligencia Artificial',
    importance: 'Esencial',
  },
  {
    key: 'aiAssistant',
    label: 'Mozo IA + Consultor Inteligente Admin',
    description: 'Asistente gastronómico para comensales en Carta QR y análisis IA sobre los KPIs del local.',
    category: 'Inteligencia Artificial',
    importance: 'Crecimiento',
  },
  {
    key: 'sibericaBrain',
    label: 'SIBERICA Brain (Piloto Automático Enterprise)',
    description: 'Cerebro operativo autónomo: mesas QR con auto-liberación, escudo anti-colapso en KDS, escudo de márgenes, Ofertas Flash anti-merma protegidas y bitácora auditable con deshacer.',
    category: 'Inteligencia Artificial',
    importance: 'Estratégico',
  },
  {
    key: 'multiBranch',
    label: 'Multi-Sucursal',
    description: 'Operación de múltiples locales y cajas paralelas bajo una sola cuenta.',
    category: 'Infraestructura & Seguridad',
    importance: 'Estratégico',
  },
  {
    key: 'executivePulse',
    label: 'Pulso Móvil Ejecutivo (/pulso) & Cierre WhatsApp ($0)',
    description: 'App instalable en el celular del dueño en tiempo real (ventas vs. semana pasada, plata real, alertas antifraude y stock) + Resumen Nocturno en 30s por WhatsApp ($0 vía wa.me) desde Caja al finalizar el día.',
    category: 'Infraestructura & Seguridad',
    importance: 'Estratégico',
  },
  {
    key: 'onlineDeliveryStore',
    label: 'Tienda Online Propia (Delivery & Retiro)',
    description: 'Portal /pedir/:slug sin comisiones de apps externas, con envío por zona y seguimiento.',
    category: 'Reputación & Crecimiento',
    importance: 'Crecimiento',
  },
  {
    key: 'automatedMessaging',
    label: 'Email Transaccional + WhatsApp Gratis ($0)',
    description: 'Emails por SMTP (comprobantes y accesos) y botones directos a WhatsApp Web ($0 costo API) para confirmar reservas, delivery y enviar tickets.',
    category: 'Reputación & Crecimiento',
    importance: 'Crecimiento',
  },
  {
    key: 'promotionsAndCoupons',
    label: 'Promociones, Happy Hour & Cupones',
    description: 'Cupones de descuento y promociones automáticas por día y horario.',
    category: 'Reputación & Crecimiento',
    importance: 'Crecimiento',
  },
  {
    key: 'flashOffers',
    label: 'Ofertas Flash en Vivo (Relámpago & Anti-Merma)',
    description: 'Lanzá ofertas por tiempo límite y cupo limitado con cuenta regresiva en SIBERICA Go, Carta QR y Tienda Online, además de Flash Happy Hour automático.',
    category: 'Reputación & Crecimiento',
    importance: 'Crecimiento',
  },
  {
    key: 'staffPinAntifraud',
    label: 'PIN Rápido & Permisos Antifraude',
    description: 'Cambio instantáneo de operador por PIN en terminal, topes de descuento y autorización de supervisor en anulaciones y notas de crédito.',
    category: 'Infraestructura & Seguridad',
    importance: 'Operativo',
  },
  {
    key: 'auditAndErrorLogs',
    label: 'Auditoría Antifraude & Exportación de Datos',
    description: 'Historial de anulaciones, notas de crédito, descuentos y exportación portable en 1 clic.',
    category: 'Infraestructura & Seguridad',
    importance: 'Esencial',
  },
  {
    key: 'offlineMenuCache',
    label: 'Carta en Caché Local sin Conexión',
    description: 'Mantiene la carta y precios accesibles en el dispositivo ante microcortes de internet.',
    category: 'Infraestructura & Seguridad',
    importance: 'Esencial',
  },
];

export type OrderStatus =
  | 'Received'
  | 'Accepted'
  | 'InPreparation'
  | 'Ready'
  | 'Delivered'
  | 'Rejected'
  | 'Cancelled';
export type TableStatus = 'available' | 'browsing' | 'occupied' | 'attention_needed' | 'reserved';
export type ReservationStatus = 'confirmed' | 'seated' | 'cancelled' | 'completed';
export type TableRequestType = 'call_waiter' | 'request_bill';
export type StaffRole = 'restaurant_admin' | 'waiter' | 'kitchen';
export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'mercadopago' | 'other';
export type InvoiceType =
  | 'Factura A'
  | 'Factura B'
  | 'Factura C'
  | 'Ticket X'
  | 'Nota de Crédito A'
  | 'Nota de Crédito B'
  | 'Nota de Crédito C';
export type TaxCondition = 'Responsable Inscripto' | 'Monotributista' | 'Exento' | 'Consumidor Final';
export type FiscalEmissionMode = 'electronic_wsfe' | 'internal';

export interface AuthUserSummary {
  uid: string;
  email: string;
  displayName: string;
}

export interface StaffPermissions {
  canCancelOrders: boolean;
  canEditAcceptedOrders: boolean;
  canApplyDiscounts: boolean;
  maxDiscountPercent: number;
  canIssueCreditNotes: boolean;
  canOpenCashDrawer: boolean;
}

export function getDefaultStaffPermissions(role: StaffRole): StaffPermissions {
  if (role === 'restaurant_admin') {
    return {
      canCancelOrders: true,
      canEditAcceptedOrders: true,
      canApplyDiscounts: true,
      maxDiscountPercent: 100,
      canIssueCreditNotes: true,
      canOpenCashDrawer: true,
    };
  }
  if (role === 'waiter') {
    return {
      canCancelOrders: false,
      canEditAcceptedOrders: false,
      canApplyDiscounts: false,
      maxDiscountPercent: 0,
      canIssueCreditNotes: false,
      canOpenCashDrawer: false,
    };
  }
  return {
    canCancelOrders: false,
    canEditAcceptedOrders: false,
    canApplyDiscounts: false,
    maxDiscountPercent: 0,
    canIssueCreditNotes: false,
    canOpenCashDrawer: false,
  };
}

export function resolveStaffPermissions(
  role: StaffRole,
  raw?: Partial<StaffPermissions> | null,
): StaffPermissions {
  const base = getDefaultStaffPermissions(role);
  if (!raw || typeof raw !== 'object') return base;
  const maxPctRaw =
    typeof raw.maxDiscountPercent === 'number' && Number.isFinite(raw.maxDiscountPercent)
      ? Math.max(0, Math.min(100, Math.round(raw.maxDiscountPercent)))
      : base.maxDiscountPercent;
  const canApplyDiscounts =
    typeof raw.canApplyDiscounts === 'boolean' ? raw.canApplyDiscounts : base.canApplyDiscounts;
  return {
    canCancelOrders:
      typeof raw.canCancelOrders === 'boolean' ? raw.canCancelOrders : base.canCancelOrders,
    canEditAcceptedOrders:
      typeof raw.canEditAcceptedOrders === 'boolean'
        ? raw.canEditAcceptedOrders
        : base.canEditAcceptedOrders,
    canApplyDiscounts,
    maxDiscountPercent: canApplyDiscounts ? Math.max(maxPctRaw, 0) : 0,
    canIssueCreditNotes:
      typeof raw.canIssueCreditNotes === 'boolean'
        ? raw.canIssueCreditNotes
        : base.canIssueCreditNotes,
    canOpenCashDrawer:
      typeof raw.canOpenCashDrawer === 'boolean'
        ? raw.canOpenCashDrawer
        : base.canOpenCashDrawer,
  };
}

export interface MembershipSummary {
  id: number;
  tenantId: number;
  branchId: number | null;
  role: StaffRole;
  isActive: boolean;
  tenantName: string;
  tenantStatus: TenantStatus;
  hasPin?: boolean;
  permissions?: StaffPermissions;
}

export interface StaffMembershipRow {
  id: number;
  tenantId: number;
  branchId: number | null;
  email: string;
  displayName?: string;
  userUid: string | null;
  role: StaffRole;
  isActive: boolean;
  hasPin?: boolean;
  permissionsJson?: StaffPermissions;
  createdAt: string;
}

export type ProductStation = 'kitchen' | 'bar';
export type PrinterConnectionMode = 'browser' | 'serial' | 'tcp';

export interface PrinterConfig {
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

export const DEFAULT_PRINTER_CONFIG: PrinterConfig = {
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

export interface TenantThemePalette {
  presetId: string;
  accentHex: string;
  accentHoverHex: string;
  sidebarHex: string;
  canvasHex: string;
  surfaceHex: string;
}

export const DEFAULT_TENANT_THEME_PALETTE: TenantThemePalette = {
  presetId: 'siberica_navy',
  accentHex: '#0066E6',
  accentHoverHex: '#0052BD',
  sidebarHex: '#061B36',
  canvasHex: '#F3F6FA',
  surfaceHex: '#FFFFFF',
};

export interface Tenant {
  id: number;
  name: string;
  slug: string;
  city: string;
  currency: string;
  plan: TenantPlan;
  status: TenantStatus;
  billingCycle?: BillingCycle;
  subscriptionStatus?: SubscriptionStatus;
  trialEndsAt?: string | null;
  currentPeriodEnd?: string | null;
  autoRenew?: boolean;
  billingEmail?: string;
  paymentMethodLabel?: string;
  aiUsageMonth?: string;
  aiUsageCount?: number;
  aiInputTokens?: number;
  aiOutputTokens?: number;
  aiTotalTokens?: number;
  lastLoginAt?: string | null;
  lastLoginEmail?: string;
  onboardingStep?: number;
  onboardingCompleted?: boolean;
  aiTone: string;
  mercadoPagoEnabled: boolean;
  mercadoPagoAccount: string;
  mercadoPagoLink: string;
  transferAlias: string;
  transferCbu: string;
  transferBankName: string;
  googleMapsReviewUrl?: string;
  feedbackPromptEnabled?: boolean;
  publicBookingEnabled?: boolean;
  avgTurnMinutes?: number;
  hasMercadoPagoApiToken?: boolean;
  hasMercadoPagoWebhookSecret?: boolean;
  deliveryEnabled?: boolean;
  pickupEnabled?: boolean;
  deliveryFeeCents?: number;
  freeDeliveryAboveCents?: number;
  deliveryMinOrderCents?: number;
  deliveryEtaMinutes?: number;
  deliveryZonesJson?: DeliveryZone[];
  pedidosYaEnabled?: boolean;
  rappiEnabled?: boolean;
  hasAggregatorWebhookSecret?: boolean;
  loyaltyEnabled?: boolean;
  loyaltyPointsPer1000Pesos?: number;
  loyaltyPesosPerPoint?: number;
  whatsappEnabled?: boolean;
  whatsappPhoneNumberId?: string;
  hasWhatsappAccessToken?: boolean;
  mpPreapprovalId?: string;
  printerConfigJson?: PrinterConfig;
  themePaletteJson?: TenantThemePalette;
  canCustomizeTheme?: boolean;
  aiOverrideJson?: TenantAiOverride | null;
  appVersion?: string;
  createdAt: string;
}

export interface TenantWithStats extends Tenant {
  branchesCount: number;
  tablesCount: number;
  productsCount: number;
  ordersCount: number;
  revenueCents: number;
  adminEmail: string | null;
  primaryBranchName?: string;
  primaryBranchAddress?: string;
  primaryBranchPhone?: string;
  staffCount?: number;
}

export interface Branch {
  id: number;
  tenantId: number;
  name: string;
  address: string;
  phone: string;
  isActive: boolean;
  isOpenNow?: boolean;
  latitude?: number | null;
  longitude?: number | null;
  cuisineTag?: string;
  discoveryBio?: string;
  coverImageUrl?: string;
  flashHappyHourEnabled?: boolean;
  flashOccupancyThresholdPct?: number;
  flashOfferLabel?: string;
  flashDurationHours?: number;
}

export interface DiningRoom {
  id: number;
  tenantId: number;
  branchId: number;
  name: string;
}

export interface RestaurantTable {
  id: number;
  tenantId: number;
  branchId: number;
  diningRoomId: number;
  code: string;
  seats: number;
  qrToken: string;
  status: TableStatus;
  mergedIntoTableId?: number | null;
  browsingStartedAt?: string | null;
  sessionStartedAt: string;
}

export interface ReservationRecord {
  id: number;
  tenantId: number;
  branchId: number;
  tableId: number;
  tableCode: string;
  customerName: string;
  customerPhone: string;
  partySize: number;
  reservedFor: string;
  status: ReservationStatus;
  notes: string;
  whatsappReminderSentAt?: string | null;
  createdByEmail: string;
  createdAt: string;
}

export interface TableRequestRecord {
  id: number;
  tenantId: number;
  branchId: number;
  tableId: number;
  tableCode: string;
  qrSessionId: string;
  type: TableRequestType;
  status: 'pending' | 'resolved';
  note: string;
  createdAt: string;
  resolvedAt: string | null;
}

export interface Category {
  id: number;
  tenantId: number;
  name: string;
  sortOrder: number;
}

export interface ProductVariant {
  id: string;
  name: string;
  priceDeltaCents: number;
}

export interface ModifierOption {
  id: string;
  name: string;
  priceDeltaCents: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  required: boolean;
  options: ModifierOption[];
}

export interface ComboOption {
  id: string;
  productId: number;
  productName: string;
  extraPriceCents: number;
}

export interface ComboGroup {
  id: string;
  name: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: ComboOption[];
}

export interface Product {
  id: number;
  tenantId: number;
  categoryId: number;
  name: string;
  description: string;
  priceCents: number;
  costCents?: number;
  imageUrl: string;
  isCombo?: boolean;
  comboGroupsJson?: ComboGroup[];
  isAvailable: boolean;
  ingredientsJson: string[];
  allergensJson: string[];
  variantsJson: ProductVariant[];
  modifierGroupsJson: ModifierGroup[];
  station?: ProductStation;
  prepMinutes: number;
  isAiPromoted?: boolean;
}

export interface ProposedCartItem {
  productId: number;
  productName: string;
  variantId?: string;
  variantName?: string;
  modifierOptionIds?: string[];
  modifiersSummary?: string[];
  comboOptionIds?: string[];
  comboSummary?: string[];
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  notes?: string;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  proposedItems?: ProposedCartItem[];
  createdAt: string;
}

export interface QRSession {
  id: string;
  token: string;
  tenantId: number;
  branchId: number;
  tableId: number;
  tableCode: string;
  createdAt: string;
  expiresAt: string;
  isClosed: boolean;
  messagesJson: ChatMessageRecord[];
}

export interface OrderItem {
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

export type OrderChannel = 'dine_in' | 'counter' | 'pickup' | 'delivery';

export interface DeliveryZone {
  id: string;
  name: string;
  feePesos: number;
  etaMinutes: number;
}

export interface Order {
  id: number;
  tenantId: number;
  branchId: number;
  tableId: number;
  tableCode: string;
  qrSessionId: string;
  idempotencyKey: string;
  orderChannel?: OrderChannel;
  externalChannelOrderId?: string;
  trackingCode?: string;
  deliveryAddress?: string;
  deliveryCustomerName?: string;
  deliveryCustomerPhone?: string;
  deliveryFeeCents?: number;
  discountCents?: number;
  promoCode?: string;
  tipCents?: number;
  waiterEmail?: string;
  guestId?: number | null;
  status: OrderStatus;
  paymentStatus: 'unpaid' | 'paid';
  itemsJson: OrderItem[];
  totalCents: number;
  customerNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface FiscalConfig {
  id?: number;
  tenantId: number;
  legalName: string;
  cuit: string;
  taxCondition: TaxCondition;
  pointOfSale: string;
  emissionMode: FiscalEmissionMode;
  iibb: string;
  activityStartDate: string;
  defaultVatRate: number;
  allowInvoiceWithoutOpenRegister?: boolean;
  afipEnvironment?: 'homologacion' | 'produccion';
  hasAfipCertificate?: boolean;
  hasAfipPrivateKey?: boolean;
  afipWsaaExpiresAt?: string | null;
  updatedAt?: string;
}

export interface CashDenominationCount {
  denominationPesos: number;
  quantity: number;
}

export interface CashRegister {
  id: number;
  tenantId: number;
  branchId: number;
  shiftName: string;
  blindDrop: boolean;
  status: 'open' | 'closed';
  openedByEmail: string;
  closedByEmail: string | null;
  openingAmountCents: number;
  expectedCashCents: number;
  declaredCashCents: number | null;
  differenceCents: number | null;
  cardTotalCents: number;
  digitalTotalCents: number;
  tipsTotalCents: number;
  discountsTotalCents: number;
  denominationsJson: CashDenominationCount[];
  notes: string;
  openedAt: string;
  closedAt: string | null;
}

export interface CashMovement {
  id: number;
  tenantId: number;
  registerId: number;
  type: 'income' | 'expense';
  category: string;
  paymentMethod: PaymentMethod;
  amountCents: number;
  description: string;
  orderId: number | null;
  actorEmail: string;
  createdAt: string;
}

export interface InvoicePaymentPart {
  method: PaymentMethod;
  amountCents: number;
  reference?: string;
}

export interface InvoiceRecord {
  id: number;
  tenantId: number;
  registerId: number | null;
  orderId: number | null;
  relatedInvoiceId: number | null;
  tableCode: string;
  pointOfSale: string;
  invoiceType: InvoiceType;
  invoiceNumber: string;
  customerName: string;
  customerTaxId: string;
  customerTaxCondition: string;
  paymentMethod: PaymentMethod;
  paymentsJson: InvoicePaymentPart[];
  subtotalCents: number;
  discountCents: number;
  netAmountCents: number;
  vatRate: number;
  vatAmountCents: number;
  tipCents: number;
  totalCents: number;
  cae: string;
  caeDueDate: string;
  status: 'issued' | 'credited';
  paymentStatus: 'paid' | 'pending' | 'refunded';
  notes: string;
  issuedByEmail: string;
  createdAt: string;
}

export interface FiscalClosureRecord {
  id: number;
  tenantId: number;
  registerId: number | null;
  closureType: 'X' | 'Z';
  zNumber: number;
  pointOfSale: string;
  fromInvoiceNumber: string;
  toInvoiceNumber: string;
  invoicesCount: number;
  creditNotesCount: number;
  netCents: number;
  vatCents: number;
  totalCents: number;
  cashCents: number;
  cardCents: number;
  digitalCents: number;
  tipsCents: number;
  issuedByEmail: string;
  createdAt: string;
}

export interface CashSummary {
  cashInCents: number;
  cardInCents: number;
  transferInCents: number;
  mercadoPagoInCents: number;
  otherInCents: number;
  totalIncomeCents: number;
  cashExpenseCents: number;
  totalExpenseCents: number;
  expectedCashCents: number;
  tipsTotalCents: number;
  discountsTotalCents: number;
  netSalesCents: number;
  vatSalesCents: number;
  grossSalesCents: number;
  invoicesCount: number;
  creditNotesCount: number;
}

export interface AuditEntry {
  id: number;
  tenantId: number | null;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  timestamp: string;
}

export interface DishPerformanceStat {
  productId: number;
  name: string;
  categoryName: string;
  priceCents: number;
  isAvailable: boolean;
  unitsSold: number;
  revenueCents: number;
}

export interface AdminAnalyticsSnapshot {
  tenantName: string;
  city: string;
  generatedAt: string;
  totalOrders: number;
  todayOrders: number;
  cancelledOrRejectedOrders: number;
  unpaidOrdersCount: number;
  totalRevenueCents: number;
  todayRevenueCents: number;
  averageTicketCents: number;
  totalTables: number;
  occupiedTables: number;
  reservedTables: number;
  attentionTables: number;
  availableTables: number;
  occupancyRatePct: number;
  pendingTableRequests: number;
  activeKitchenOrders: number;
  confirmedReservationsCount: number;
  confirmedReservationsGuests: number;
  totalProducts: number;
  pausedProductsCount: number;
  openRegisterStatus: 'open' | 'closed';
  openRegisterSalesCents: number;
  topDishes: DishPerformanceStat[];
  lowRotationDishes: DishPerformanceStat[];
  categoryDemand: Array<{ name: string; unitsSold: number; revenueCents: number }>;
  paymentBreakdown: Array<{ method: string; totalCents: number; count: number }>;
  peakHours: Array<{ hourLabel: string; ordersCount: number }>;
}

export interface ExecutivePulseAlertItem {
  id: string;
  timestamp: string;
  action: string;
  actorEmail: string;
  details: string;
  severity: 'high' | 'medium';
}

export interface ExecutivePulseSnapshot {
  tenant: {
    id: number;
    name: string;
    city: string;
    slug: string;
    planCode: string;
  };
  generatedAt: string;
  selectedBranchId: number | null;
  branches: Array<{ id: number; name: string; isActive: boolean; phone?: string }>;
  realtime: {
    totalTables: number;
    occupiedTables: number;
    reservedTables: number;
    attentionTables: number;
    availableTables: number;
    occupancyRatePct: number;
    pendingTableRequests: number;
    kitchenQueuedCount: number;
    kitchenInPrepCount: number;
    kitchenReadyCount: number;
    delayedOrdersCount: number;
    unpaidOrdersCount: number;
    unpaidTotalCents: number;
  };
  salesComparison: {
    todayRevenueCents: number;
    todayOrdersCount: number;
    todayAverageTicketCents: number;
    lastWeekSameDayRevenueCents: number;
    lastWeekSameDayOrdersCount: number;
    lastWeekDayLabel: string;
    deltaCents: number;
    deltaPercent: number | null;
  };
  paymentBreakdownToday: Array<{
    method: PaymentMethod;
    label: string;
    totalCents: number;
    count: number;
  }>;
  cashSummary: {
    openRegisters: Array<{
      id: number;
      branchId: number;
      branchName: string;
      shiftName: string;
      openedByEmail: string;
      openedAt: string;
      openingAmountCents: number;
      expectedCashCents: number;
      cashInCents: number;
      cashExpenseCents: number;
      cardInCents: number;
      transferInCents: number;
      mercadoPagoInCents: number;
      otherInCents: number;
      tipsTotalCents: number;
      discountsTotalCents: number;
      blindDrop: boolean;
    }>;
    latestClosedRegister: {
      id: number;
      branchId: number;
      branchName: string;
      shiftName: string;
      closedByEmail: string;
      closedAt: string;
      openingAmountCents: number;
      expectedCashCents: number;
      declaredCashCents: number;
      differenceCents: number;
      cardTotalCents: number;
      digitalTotalCents: number;
      tipsTotalCents: number;
      discountsTotalCents: number;
    } | null;
    todayCashIncomeCents: number;
    todayCashExpenseCents: number;
    todayNetCashCents: number;
  };
  antifraudAlerts: ExecutivePulseAlertItem[];
  reputationAlerts: Array<{
    id: number;
    rating: number;
    comment: string;
    tableCode: string;
    createdAt: string;
  }>;
  lowStockItems: Array<{
    productId: number;
    productName: string;
    categoryName: string;
    currentUnits: number;
    minUnits: number;
    isOutOfStock: boolean;
  }>;
  recentOrders: Array<{
    id: number;
    tableCode: string;
    orderChannel: string;
    status: OrderStatus;
    paymentStatus: string;
    totalCents: number;
    createdAt: string;
    itemsCount: number;
  }>;
  whatsappSummaryText: string;
}

export interface RagRetrievalMeta {
  embeddingModel: string;
  retrievedChunks: number;
  totalIndexedChunks: number;
  newlyEmbeddedChunks: number;
  contextTokenEstimate: number;
}

export interface AdminAiInsights {
  executiveSummary: string;
  alerts: Array<{
    severity: 'high' | 'medium' | 'low';
    title: string;
    detail: string;
  }>;
  dishRecommendations: Array<{
    dishName: string;
    category: string;
    reason: string;
    suggestedAction: string;
  }>;
  managementTips: Array<{
    area: string;
    impact: string;
    title: string;
    description: string;
  }>;
}

export type ErrorReportSourceApp =
  | 'portal'
  | 'owner'
  | 'admin'
  | 'waiter'
  | 'kitchen'
  | 'qr'
  | 'backend';

export type ErrorReportSeverity = 'error' | 'console_error' | 'warning' | 'fatal';
export type ErrorReportStatus = 'new' | 'investigating' | 'resolved';

export interface ErrorReportRecord {
  id: number;
  tenantId: number | null;
  tenantName: string;
  sourceApp: ErrorReportSourceApp;
  severity: ErrorReportSeverity;
  message: string;
  stackTrace: string;
  urlPath: string;
  reporterEmail: string;
  userNotes: string;
  status: ErrorReportStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export interface OwnerAuthStatus {
  configured: boolean;
  envControlled: boolean;
}

export type AiMode = 'online' | 'local';
export type LocalAiProvider = 'ollama' | 'openai_compatible';
export type TenantAiOverrideMode = 'inherit' | 'online' | 'local';

export interface TenantAiOverride {
  mode: TenantAiOverrideMode;
  aiEnabled?: boolean;
  onlineChatModel?: string;
  onlineFallbackModel?: string;
  onlineEmbeddingModel?: string;
  localProvider?: LocalAiProvider;
  localBaseUrl?: string;
  localChatModel?: string;
  localEmbeddingModel?: string;
  localRequestTimeoutMs?: number;
  updatedByEmail?: string;
  updatedAt?: string;
}

export interface TenantAiSettingsSnapshot {
  tenantId: number;
  tenantName: string;
  override: TenantAiOverride | null;
  globalSettings: SaasSettingsRecord;
  effectiveSettings: SaasSettingsRecord & { effectiveScope: 'global' | 'tenant' };
}

export interface SaasSettingsRecord {
  id: number;
  brandName: string;
  supportEmail: string;
  defaultCurrency: string;
  defaultVatRate: number;
  defaultPrepMinutes: number;
  qrSessionTtlHours: number;
  reservationBlockMinutes: number;
  maxOrderItemsPerSubmit: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  errorCaptureConsoleEnabled: boolean;
  auditRetentionDays: number;
  aiEnabled: boolean;
  aiMode: AiMode;
  onlineChatModel: string;
  onlineFallbackModel: string;
  onlineEmbeddingModel: string;
  localProvider: LocalAiProvider;
  localBaseUrl: string;
  localChatModel: string;
  localEmbeddingModel: string;
  localRequestTimeoutMs: number;
  ragTopKQr: number;
  ragTopKAdmin: number;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpFromEmail?: string;
  smtpReplyTo?: string;
  hasSmtpPassword?: boolean;
  whatsappPhoneNumberId?: string;
  hasWhatsappAccessToken?: boolean;
  saasMpPublicKey?: string;
  hasSaasMpAccessToken?: boolean;
  hasSaasMpWebhookSecret?: boolean;
  autoBillingEnabled?: boolean;
  lastBillingRunAt?: string | null;
  lastPurgeRunAt?: string | null;
  systemVersion: string;
  systemVersionNotes: string;
  systemVersionUpdatedAt: string;
  updatedByEmail: string;
  updatedAt: string;
}

export interface AiConnectionTestResult {
  ok: boolean;
  mode: AiMode;
  chatModel: string;
  embeddingModel: string;
  embeddingDimensions: number;
  chatReplyPreview: string;
  latencyMs: number;
  warning?: string;
}

export function formatARS(cents: number): string {
  const pesos = Math.round(cents / 100);
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(pesos);
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; textClass: string; bgClass: string }
> = {
  Received: {
    label: 'Recibido',
    textClass: 'text-amber-700',
    bgClass: 'bg-amber-50 border-amber-200',
  },
  Accepted: {
    label: 'Aceptado',
    textClass: 'text-sky-700',
    bgClass: 'bg-sky-50 border-sky-200',
  },
  InPreparation: {
    label: 'En Preparación',
    textClass: 'text-indigo-700',
    bgClass: 'bg-indigo-50 border-indigo-200',
  },
  Ready: {
    label: 'Listo para Servir',
    textClass: 'text-emerald-700',
    bgClass: 'bg-emerald-50 border-emerald-200',
  },
  Delivered: {
    label: 'Entregado',
    textClass: 'text-slate-600',
    bgClass: 'bg-slate-100 border-slate-200',
  },
  Rejected: {
    label: 'Rechazado',
    textClass: 'text-red-700',
    bgClass: 'bg-red-50 border-red-200',
  },
  Cancelled: {
    label: 'Cancelado',
    textClass: 'text-red-700',
    bgClass: 'bg-red-50 border-red-200',
  },
};

export const ROLE_LABELS: Record<StaffRole, string> = {
  restaurant_admin: 'Admin Restaurante',
  waiter: 'Mozo / Salón',
  kitchen: 'Cocina y Barra',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta Débito/Crédito',
  transfer: 'Transferencia',
  mercadopago: 'Mercado Pago / QR',
  other: 'Cuenta Corriente / Otro',
};

export const ARG_BILL_DENOMINATIONS = [20000, 10000, 2000, 1000, 500, 200, 100];

export const DISH_IMAGE_GALLERY: Array<{ label: string; url: string }> = [
  { label: 'Bife / Parrilla', url: '/src/assets/images/dish_bife_chorizo_1795218607815.jpg' },
  { label: 'Empanadas / Entrada', url: '/src/assets/images/dish_empanadas_1795218608492.jpg' },
  { label: 'Pastas artesanales', url: '/src/assets/images/dish_sorrentinos_1795218608064.jpg' },
  { label: 'Salmón / Pescados', url: '/src/assets/images/dish_salmon_grill_1795218606535.jpg' },
  { label: 'Postre / Flan', url: '/src/assets/images/dish_flan_dulce_1795218608082.jpg' },
  { label: 'Bebida / Trago', url: '/src/assets/images/dish_spritz_botanico_1795218607798.jpg' },
];

export interface QrPaymentIntentRecord {
  id: number;
  tenantId: number;
  qrSessionId: string;
  tableId: number;
  tableCode: string;
  mode: 'full' | 'split_equal' | 'selected_items';
  splitPeopleCount: number;
  orderIdsJson: number[];
  itemKeysJson: string[];
  amountCents: number;
  tipCents: number;
  totalCents: number;
  currency: string;
  provider: 'mercadopago' | 'mercadopago_simulated';
  externalPreferenceId: string;
  externalPaymentId: string;
  checkoutUrl: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  idempotencyKey: string;
  paidAt: string | null;
  createdAt: string;
}

export interface GuestFeedbackRecord {
  id: number;
  tenantId: number;
  tableId: number | null;
  tableCode: string;
  qrSessionId: string;
  rating: number;
  comment: string;
  guestName: string;
  guestContact: string;
  routedTo: 'google_maps' | 'private_alert';
  status: 'new' | 'acknowledged' | 'resolved';
  staffNotes: string;
  resolvedByEmail: string;
  resolvedAt: string | null;
  createdAt: string;
}

export interface WaitlistEntryRecord {
  id: number;
  tenantId: number;
  branchId: number;
  trackingToken: string;
  customerName: string;
  customerPhone: string;
  partySize: number;
  notes: string;
  status: 'waiting' | 'notified' | 'seated' | 'cancelled' | 'no_show';
  assignedTableId: number | null;
  assignedTableCode: string;
  estimatedWaitMinutes: number;
  positionAhead?: number;
  notifiedAt: string | null;
  seatedAt: string | null;
  createdAt: string;
}

export type IngredientUnit = 'kg' | 'g' | 'l' | 'ml' | 'un';

export interface IngredientRecord {
  id: number;
  tenantId: number;
  name: string;
  unit: IngredientUnit;
  currentStockMilli: number;
  minStockMilli: number;
  costPerUnitCents: number;
  previousCostPerUnitCents: number;
  costChangePct: number;
  isLowStock: boolean;
  lastSupplier: string;
  lastPurchaseAt: string | null;
  updatedAt: string;
}

export interface SimpleProductStockItem {
  productId: number;
  productName: string;
  categoryName: string;
  priceCents: number;
  isAvailable: boolean;
  tracked: boolean;
  ingredientId: number | null;
  currentUnits: number;
  minUnits: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  updatedAt: string | null;
}

export interface ProductRecipeLineRecord {
  id: number;
  tenantId: number;
  productId: number;
  ingredientId: number;
  ingredientName: string;
  unit: IngredientUnit;
  quantityMilli: number;
  costPerUnitCents: number;
  lineCostCents: number;
}

export interface StockMovementRecord {
  id: number;
  tenantId: number;
  ingredientId: number;
  ingredientName?: string;
  unit?: IngredientUnit;
  type: 'purchase' | 'order_deduction' | 'order_restore' | 'waste' | 'adjustment';
  deltaMilli: number;
  unitCostCents: number;
  totalCostCents: number;
  supplierName: string;
  notes: string;
  orderId: number | null;
  actorEmail: string;
  createdAt: string;
}

export type MenuEngineeringQuadrant = 'star' | 'plowhorse' | 'puzzle' | 'dog';

export interface MenuEngineeringDishMetric {
  productId: number;
  name: string;
  categoryName: string;
  priceCents: number;
  recipeCostCents: number;
  hasRecipe: boolean;
  grossMarginCents: number;
  foodCostPct: number;
  marginPct: number;
  unitsSold: number;
  totalProfitCents: number;
  quadrant: MenuEngineeringQuadrant;
  isAiPromoted: boolean;
  highestCostSpikeIngredient: string | null;
  highestCostSpikePct: number;
}

export interface MenuEngineeringCopilotRecommendation {
  productId: number | null;
  dishName: string;
  type: 'price_adjust' | 'promote_in_ai' | 'recipe_review' | 'purchase_alert';
  urgency: 'high' | 'medium' | 'low';
  headline: string;
  reason: string;
  suggestedPricePesos: number | null;
  suggestedActionLabel: string;
}

export interface MenuEngineeringReport {
  generatedAt: string;
  avgFoodCostPct: number;
  avgUnitsSold: number;
  lowStockCount: number;
  costSpikeIngredients: IngredientRecord[];
  dishes: MenuEngineeringDishMetric[];
}

export interface ImportedMenuCategoryDraft {
  name: string;
  items: Array<{
    name: string;
    description: string;
    pricePesos: number;
    station: 'kitchen' | 'bar';
    prepMinutes: number;
    ingredients: string[];
    allergens: string[];
  }>;
}

export interface ImportedMenuDraft {
  sourceKind: 'image' | 'pdf' | 'csv_text';
  detectedCurrency: string;
  categories: ImportedMenuCategoryDraft[];
  warnings: string[];
}

export interface GuestProfileRecord {
  id: number;
  tenantId: number;
  name: string;
  phone: string;
  email: string;
  loyaltyPoints: number;
  totalSpentCents: number;
  visitsCount: number;
  lastVisitAt: string | null;
  favoriteDishesJson: string[];
  notes: string;
  createdAt: string;
}

export type PromotionType = 'percent_discount' | 'fixed_discount' | 'happy_hour_2x1' | 'free_delivery';

export interface PromotionRecord {
  id: number;
  tenantId: number;
  name: string;
  code: string;
  type: PromotionType;
  value: number;
  minOrderCents: number;
  daysOfWeekJson: number[];
  startHour: number;
  endHour: number;
  channel: 'all' | 'dine_in' | 'delivery';
  isActive: boolean;
  usageCount: number;
  createdAt: string;
}

export interface SupplierRecord {
  id: number;
  tenantId: number;
  name: string;
  taxId: string;
  contactName: string;
  phone: string;
  email: string;
  paymentTerms: string;
  notes: string;
  isActive: boolean;
  createdAt: string;
}

export interface PurchaseOrderItem {
  ingredientId: number;
  ingredientName: string;
  unit: IngredientUnit;
  quantityUnits: number;
  unitCostCents: number;
}

export interface PurchaseOrderRecord {
  id: number;
  tenantId: number;
  supplierId: number;
  supplierName: string;
  status: 'draft' | 'sent' | 'received' | 'cancelled';
  itemsJson: PurchaseOrderItem[];
  totalCents: number;
  invoiceNumber: string;
  notes: string;
  expectedDate: string;
  receivedAt: string | null;
  createdByEmail: string;
  createdAt: string;
}

export interface StaffShiftRecord {
  id: number;
  tenantId: number;
  branchId: number;
  userEmail: string;
  userName: string;
  role: StaffRole;
  status: 'open' | 'closed';
  openedAt: string;
  closedAt: string | null;
  tipsCashCents: number;
  tipsDigitalCents: number;
  ordersCount: number;
  salesCents: number;
  notes: string;
}

export interface MessageDeliveryRecord {
  id: number;
  tenantId: number | null;
  channel: 'email' | 'whatsapp';
  recipient: string;
  subject: string;
  body: string;
  eventType: string;
  status: 'sent' | 'simulated' | 'failed';
  providerMessageId: string;
  errorMessage: string;
  createdAt: string;
}

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  dine_in: 'Salón (Mesa)',
  counter: 'Mostrador',
  pickup: 'Retiro en Local',
  delivery: 'Delivery Propio',
};

export type FlashOfferDiscountType = 'percent' | 'fixed_price' | 'two_for_one';

export interface FlashOfferRecord {
  id: number;
  tenantId: number;
  branchId: number | null;
  branchName?: string | null;
  productId: number | null;
  productName?: string | null;
  productImageUrl?: string;
  title: string;
  description: string;
  discountType: FlashOfferDiscountType;
  discountPercent: number;
  originalPriceCents: number;
  flashPriceCents: number;
  totalUnits: number | null;
  claimedUnits: number;
  remainingUnits: number | null;
  channel: 'all' | 'dine_in' | 'delivery';
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  isLiveNow: boolean;
  createdByEmail?: string;
  createdAt: string;
}

export interface PublicDiscoveryOffer {
  id: number;
  name: string;
  code: string;
  type: PromotionType;
  value: number;
  startHour: number;
  endHour: number;
  label: string;
  isActiveNow: boolean;
  isFlashAuto?: boolean;
  isFlashOffer?: boolean;
  flashOfferId?: number;
  endsAt?: string;
  remainingUnits?: number | null;
  totalUnits?: number | null;
  productId?: number | null;
  productName?: string | null;
  originalPriceCents?: number;
  flashPriceCents?: number;
  channel?: 'all' | 'dine_in' | 'delivery';
}

export interface PublicDiscoveryFlashHappyHour {
  active: boolean;
  offerLabel: string;
  durationHours: number;
  occupancyPct: number;
  thresholdPct: number;
  availableTablesCount: number;
  headline: string;
}

export interface PublicDiscoveryProductPreview {
  id: number;
  name: string;
  description: string;
  priceCents: number;
  imageUrl: string;
  isCombo: boolean;
}

export interface PublicDiscoveryVenue {
  branchId: number;
  tenantId: number;
  slug: string;
  restaurantName: string;
  branchName: string;
  city: string;
  address: string;
  phone: string;
  plan: TenantPlan;
  isFreeTier?: boolean;
  cuisineTag: string;
  discoveryBio: string;
  coverImageUrl: string;
  isOpenNow: boolean;
  latitude: number | null;
  longitude: number | null;
  distanceKm: number | null;
  walkingMinutes: number | null;
  availableTablesCount: number;
  totalTablesCount: number;
  occupancyPct?: number;
  flashHappyHour?: PublicDiscoveryFlashHappyHour | null;
  activeFlashOffers?: FlashOfferRecord[];
  ratingAvg: number | null;
  ratingCount: number;
  publicBookingEnabled: boolean;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  themeAccentHex: string;
  activeOffers: PublicDiscoveryOffer[];
  featuredProducts: PublicDiscoveryProductPreview[];
  combosCount: number;
}

export type AiUsageFeature =
  | 'diner_assistant'
  | 'admin_insights'
  | 'admin_copilot'
  | 'menu_importer'
  | 'menu_engineering'
  | 'rag_embedding';

export interface OwnerTelemetryDailyPoint {
  date: string;
  label: string;
  tokensTotal: number;
  aiRequests: number;
  ordersCount: number;
  revenueCents: number;
  errorsCount: number;
}

export interface OwnerTenantTelemetryItem {
  tenantId: number;
  name: string;
  slug: string;
  city: string;
  plan: TenantPlan;
  status: TenantStatus;
  subscriptionStatus: SubscriptionStatus;
  billingCycle: BillingCycle;
  appVersion: string;
  systemVersion: string;
  isVersionOutdated: boolean;
  createdAt: string;
  adminEmail: string | null;

  // Session & Activity
  lastLoginAt: string | null;
  lastLoginEmail: string;
  daysSinceLastLogin: number | null;
  lastOrderAt: string | null;
  lastActivityAt: string | null;
  activityStatus: 'active' | 'low' | 'dormant' | 'never_logged_in';

  // AI Tokens & Quota
  aiInputTokens: number;
  aiOutputTokens: number;
  aiTotalTokens: number;
  aiTokensLast30d: number;
  aiCallsTotal: number;
  aiCallsLast30d: number;
  aiUsageMonth: string;
  aiUsageCount: number;
  monthlyAiLimit: number;
  aiQuotaPct: number;
  tokensByFeature: Record<AiUsageFeature, number>;

  // Errors & Stability
  errorsTotal: number;
  errorsOpen: number;
  errorsNew: number;
  errorsInvestigating: number;
  errorsResolved: number;
  errorsCriticalOpen: number;
  errorsLast7d: number;
  lastErrorAt: string | null;
  errorsByApp: Record<string, number>;

  // System Usage & Capacity
  ordersTotal: number;
  orders30d: number;
  orders7d: number;
  cancelledOrders30d: number;
  revenueTotalCents: number;
  revenue30dCents: number;
  invoicesCount: number;
  invoices30dCount: number;
  openRegistersCount: number;
  reservationsTotal: number;
  reservationsUpcoming: number;
  feedbacksCount: number;
  avgRating: number | null;
  messagesSent30d: number;
  auditActions30d: number;
  ingredientsCount: number;
  branchesCount: number;
  maxBranches: number;
  tablesCount: number;
  maxTables: number;
  productsCount: number;
  maxProducts: number;
  staffCount: number;
  maxStaffUsers: number;
  capacitySaturationPct: number;

  // Health & Risk
  healthScore: number;
  riskFlags: string[];
}

export interface OwnerTenantsTelemetryReport {
  generatedAt: string;
  systemVersion: string;
  summary: {
    totalTenants: number;
    activeTenants: number;
    suspendedTenants: number;
    activeLast24hCount: number;
    activeLast7dCount: number;
    dormantOrNeverCount: number;
    totalTokensAllTime: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    tokensLast30d: number;
    aiCallsLast30d: number;
    errorsTotal: number;
    errorsOpen: number;
    errorsCriticalOpen: number;
    orders30d: number;
    revenue30dCents: number;
    invoices30d: number;
    messagesSent30d: number;
    avgHealthScore: number;
  };
  tokensByFeatureGlobal: Array<{
    feature: AiUsageFeature;
    label: string;
    tokens: number;
    calls: number;
  }>;
  errorsByAppGlobal: Array<{
    sourceApp: string;
    total: number;
    open: number;
  }>;
  dailySeries: OwnerTelemetryDailyPoint[];
  tenants: OwnerTenantTelemetryItem[];
}

export interface DinerUserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  authProvider: 'local' | 'google' | 'both';
  createdAt: string;
}

export interface DinerSavedItemRecord {
  id: number;
  itemType: 'restaurant' | 'dish';
  tenantId: number;
  branchId: number;
  productId: number | null;
  venueName: string;
  venueSlug: string;
  branchName: string;
  city: string;
  address: string;
  cuisineTag: string;
  itemTitle: string;
  itemPriceCents: number | null;
  itemImageUrl: string;
  note: string;
  shareCode: string;
  createdAt: string;
}

export interface PublicRecommendationPayload {
  saved: DinerSavedItemRecord;
  recommendedBy: string;
  isOpenNow: boolean;
  latitude: number | null;
  longitude: number | null;
}

export interface ResolvedSibericaQrPayload {
  qrToken: string;
  tenantId: number;
  tenantName: string;
  slug: string;
  branchId: number;
  branchName: string;
  tableId: number;
  tableCode: string;
  tableStatus: string;
  redirectPath: string;
}

export type BrainAutonomyMode = 'copilot' | 'balanced' | 'autopilot';
export type BrainKdsShieldLevel = 'normal' | 'warning' | 'critical';
export type BrainDecisionPillar =
  | 'qr_floor'
  | 'kds_shield'
  | 'margin_shield'
  | 'flash_anti_waste'
  | 'system';
export type BrainDecisionStatus =
  | 'executed'
  | 'pending_approval'
  | 'approved'
  | 'reverted'
  | 'dismissed';

export type BrainDecisionUndoPayload =
  | {
      kind: 'table_status';
      tableId: number;
      tableCode: string;
      previousStatus: TableStatus;
      targetStatus: TableStatus;
    }
  | {
      kind: 'kds_override';
      previousEtaMinutes: number;
      newEtaMinutes: number;
      previousDeliveryEnabled: boolean;
      newDeliveryEnabled: boolean;
      previousLevel: BrainKdsShieldLevel;
      newLevel: BrainKdsShieldLevel;
      appliedExtraMinutes: number;
      pausedDelivery: boolean;
    }
  | {
      kind: 'product_price';
      productId: number;
      productName: string;
      previousPriceCents: number;
      newPriceCents: number;
      costCents: number;
    }
  | {
      kind: 'flash_offer';
      flashOfferId?: number;
      productId: number;
      productName: string;
      title: string;
      discountPercent: number;
      totalUnits: number;
      durationMinutes: number;
    };

export interface BrainConfigRecord {
  id: number;
  tenantId: number;
  enabled: boolean;
  autonomyMode: BrainAutonomyMode;
  qrAutoOccupancyEnabled: boolean;
  qrBrowsingTimeoutMinutes: number;
  qrAutoReleasePaidMinutes: number;
  kdsShieldEnabled: boolean;
  kdsWarningThresholdOrders: number;
  kdsCriticalThresholdOrders: number;
  kdsWarningExtraMinutes: number;
  kdsPauseDeliveryOnCritical: boolean;
  kdsCurrentLoadCount: number;
  kdsShieldLevel: BrainKdsShieldLevel;
  kdsAppliedExtraMinutes: number;
  kdsAutoPausedDelivery: boolean;
  marginShieldEnabled: boolean;
  minTargetMarginPct: number;
  marginAutoAdjustPrices: boolean;
  priceRoundingStepPesos: number;
  autoFlashAntiWasteEnabled: boolean;
  autoFlashOccupancyMaxPct: number;
  autoFlashMinProtectedMarginPct: number;
  autoFlashDurationMinutes: number;
  autoFlashMaxDiscountPct: number;
  lastEvaluatedAt: string | null;
  updatedByEmail: string;
  updatedAt: string;
}

export interface BrainDecisionRecord {
  id: number;
  tenantId: number;
  pillar: BrainDecisionPillar;
  actionType: string;
  title: string;
  reason: string;
  status: BrainDecisionStatus;
  entityType: string;
  entityId: string;
  impactLabel: string;
  undoPayloadJson: BrainDecisionUndoPayload | null;
  canUndo: boolean;
  revertedByEmail: string;
  revertedAt: string | null;
  createdAt: string;
}

export interface BrainMarginItem {
  productId: number;
  productName: string;
  priceCents: number;
  costCents: number;
  costSource: 'recipe' | 'direct' | 'none';
  marginPct: number | null;
  suggestedPriceCents: number | null;
  belowTarget: boolean;
  isAvailable: boolean;
}

export interface BrainAntiWasteCandidate {
  productId: number;
  productName: string;
  currentUnits: number;
  priceCents: number;
  costCents: number;
  recommendedDiscountPct: number;
  protectedFlashPriceCents: number;
  protectedMarginPct: number;
}

export interface BrainWorkspacePayload {
  config: BrainConfigRecord;
  decisions: BrainDecisionRecord[];
  liveSnapshot: {
    salon: {
      totalTables: number;
      availableTables: number;
      browsingTables: number;
      occupiedTables: number;
      attentionTables: number;
      reservedTables: number;
      occupancyPct: number;
    };
    kds: {
      activeQueueCount: number;
      avgPrepMinutes: number;
      shieldLevel: BrainKdsShieldLevel;
      appliedExtraMinutes: number;
      autoPausedDelivery: boolean;
      baseEtaMinutes: number;
      effectiveEtaMinutes: number;
      deliveryEnabled: boolean;
    };
    margins: {
      trackedProductsCount: number;
      belowMarginCount: number;
      items: BrainMarginItem[];
    };
    antiWaste: {
      currentOccupancyPct: number;
      eligibleByOccupancy: boolean;
      candidates: BrainAntiWasteCandidate[];
    };
  };
}

