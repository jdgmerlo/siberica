import {
  AlertTriangle,
  Brain,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Crown,
  ExternalLink,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Smartphone,
  Store,
  Truck,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useOfflineSyncQueue } from '../hooks/useOfflineSyncQueue.ts';
import { useWebSocketRoom } from '../hooks/useWebSocketRoom.ts';
import { SibericaLogoMark } from './SibericaLogo.tsx';
import { SystemVersionBanner } from './SystemVersionBanner.tsx';
import {
  cashCacheKey,
  formatCachedTime,
  readOfflineCache,
  saveOfflineCache,
  workspaceCacheKey,
} from '../lib/offlineCache.ts';
import { mergeOfflineQueueIntoOrders } from '../lib/offlineQueue.ts';
import {
  DEFAULT_PRINTER_CONFIG,
  DISH_IMAGE_GALLERY,
  ROLE_LABELS,
  formatARS,
  type AuditEntry,
  type AuthUserSummary,
  type BillingCycle,
  type Branch,
  type CashMovement,
  type CashRegister,
  type CashSummary,
  type Category,
  type DiningRoom,
  type FiscalClosureRecord,
  type FiscalConfig,
  type GuestFeedbackRecord,
  type ImportedMenuDraft,
  type InvoiceRecord,
  type MembershipSummary,
  type Order,
  type OrderStatus,
  type PlanChangeRequestRecord,
  type PlanFeatures,
  type PrinterConfig,
  type Product,
  type ProductStation,
  type QrPaymentIntentRecord,
  type ReservationRecord,
  type ReservationStatus,
  type RestaurantTable,
  type SaasPlanRecord,
  type StaffMembershipRow,
  type StaffPermissions,
  type StaffRole,
  type SubscriptionInvoiceRecord,
  type Tenant,
  type TenantEntitlements,
} from '../types.ts';
import {
  buildKitchenTicketEscPos,
  bytesToBase64,
  sendEscPosOverWebSerial,
} from '../utils/escpos.ts';
import { AdminAiAdvisorTab } from './AdminAiAdvisorTab.tsx';
import { AdminBrainTab } from './AdminBrainTab.tsx';
import { AdminCashBillingTab } from './AdminCashBillingTab.tsx';
import { AdminDeliveryCrmTab } from './AdminDeliveryCrmTab.tsx';
import { AdminPaymentSettingsTab } from './AdminPaymentSettingsTab.tsx';
import { AdminReservationsReputationTab } from './AdminReservationsReputationTab.tsx';
import { AdminStockMenuEngTab } from './AdminStockMenuEngTab.tsx';
import { AdminAiMenuImporterModal } from './admin/AdminAiMenuImporterModal.tsx';
import { AdminAuditLogsTab } from './admin/AdminAuditLogsTab.tsx';
import { AdminDishEditModal } from './admin/AdminDishEditModal.tsx';
import { AdminMenuTab } from './admin/AdminMenuTab.tsx';
import { AdminQrOrdersTab } from './admin/AdminQrOrdersTab.tsx';
import { AdminStaffSecurityModals } from './admin/AdminStaffSecurityModals.tsx';
import { AdminStaffTab } from './admin/AdminStaffTab.tsx';
import { AdminSubscriptionTab } from './admin/AdminSubscriptionTab.tsx';
import { AdminTablesTab } from './admin/AdminTablesTab.tsx';
import {
  fromComboDrafts,
  toComboDrafts,
  type ComboGroupDraft,
} from './admin/ComboGroupsEditor.tsx';
import {
  fromModifierDrafts,
  fromVariantDrafts,
  toModifierDrafts,
  toVariantDrafts,
  type ModifierGroupDraft,
  type VariantDraft,
} from './admin/DishVariantsModifiersEditor.tsx';
import { ChangePasswordModal } from './ChangePasswordModal.tsx';
import { DemoSandboxBanner } from './DemoSandboxBanner.tsx';
import { InlineErrorAlert, useErrorReporter } from './ErrorReporterProvider.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { RestaurantLoginGate } from './RestaurantLoginGate.tsx';
import { QuickPinSwitchButton } from './StaffPinControls.tsx';

interface RestaurantAdminAppProps {
  initialTenantId: number | null;
  authToken: string | null;
  authUser: AuthUserSummary | null;
  memberships: MembershipSummary[];
  authError: string | null;
  onLogin: (email: string, password: string) => Promise<void>;
  onLogout: () => void;
  onSwitchSession?: (
    token: string,
    user: AuthUserSummary,
    memberships: MembershipSummary[],
    switched?: MembershipSummary,
  ) => void;
}

type AdminTab =
  | 'ai_advisor'
  | 'brain'
  | 'menu'
  | 'stock'
  | 'tables'
  | 'orders_qr'
  | 'delivery_crm'
  | 'reservations_reputation'
  | 'cash'
  | 'payments'
  | 'staff'
  | 'audit'
  | 'subscription';

export function RestaurantAdminApp({
  initialTenantId,
  authToken,
  authUser,
  memberships,
  authError,
  onLogin,
  onLogout,
  onSwitchSession,
}: RestaurantAdminAppProps) {
  const adminMemberships = useMemo(
    () => memberships.filter((m) => m.role === 'restaurant_admin'),
    [memberships],
  );

  const [selectedTenantId, setSelectedTenantId] = useState<number | null>(initialTenantId);
  const activeMembership = useMemo(
    () =>
      adminMemberships.find((m) => m.tenantId === selectedTenantId) || adminMemberships[0] || null,
    [adminMemberships, selectedTenantId],
  );

  const [activeTab, setActiveTab] = useState<AdminTab>(() => {
    if (typeof window !== 'undefined') {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t === 'reservations' || t === 'reputation') {
        return 'reservations_reputation';
      }
      if (
        t === 'ai_advisor' ||
        t === 'brain' ||
        t === 'menu' ||
        t === 'stock' ||
        t === 'tables' ||
        t === 'orders_qr' ||
        t === 'delivery_crm' ||
        t === 'reservations_reputation' ||
        t === 'cash' ||
        t === 'payments' ||
        t === 'staff' ||
        t === 'audit' ||
        t === 'subscription'
      ) {
        return t;
      }
    }
    return 'ai_advisor';
  });
  const [brainRefreshSignal, setBrainRefreshSignal] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [diningRooms, setDiningRooms] = useState<DiningRoom[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [staff, setStaff] = useState<StaffMembershipRow[]>([]);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [guestFeedbacks, setGuestFeedbacks] = useState<GuestFeedbackRecord[]>([]);
  const [qrPaymentIntents, setQrPaymentIntents] = useState<QrPaymentIntentRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const { setReporterContext } = useErrorReporter();

  useEffect(() => {
    setReporterContext({
      sourceApp: 'admin',
      tenantId: activeMembership?.tenantId || null,
      tenantName: tenant?.name || activeMembership?.tenantName || null,
      authToken,
      qrSessionId: null,
    });
  }, [activeMembership, tenant?.name, authToken, setReporterContext]);

  useEffect(() => {
    if (typeof window === 'undefined' || !authToken || !activeMembership) return;
    const url = new URL(window.location.href);
    const nextTid = String(activeMembership.tenantId);
    if (url.searchParams.get('tenantId') !== nextTid || url.searchParams.get('tab') !== activeTab) {
      url.searchParams.set('tenantId', nextTid);
      url.searchParams.set('tab', activeTab);
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [authToken, activeMembership, activeTab]);

  // Cash Register & Billing State
  const [fiscalConfig, setFiscalConfig] = useState<FiscalConfig | null>(null);
  const [openRegister, setOpenRegister] = useState<CashRegister | null>(null);
  const [openRegisters, setOpenRegisters] = useState<CashRegister[]>([]);
  const [selectedRegisterId, setSelectedRegisterId] = useState<number | null>(null);
  const [closedRegisters, setClosedRegisters] = useState<CashRegister[]>([]);
  const [cashMovements, setCashMovements] = useState<CashMovement[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [fiscalClosures, setFiscalClosures] = useState<FiscalClosureRecord[]>([]);
  const [unpaidOrders, setUnpaidOrders] = useState<Order[]>([]);
  const [cashSummary, setCashSummary] = useState<CashSummary | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  // Menu & Category CRUD
  const [catName, setCatName] = useState('');
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<number | null>(null);

  const [prodCategoryId, setProdCategoryId] = useState<number>(0);
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPricePesos, setProdPricePesos] = useState('');
  const [prodIngredients, setProdIngredients] = useState('');
  const [prodAllergens, setProdAllergens] = useState('');
  const [prodPrepMinutes, setProdPrepMinutes] = useState('15');
  const [prodImageUrl, setProdImageUrl] = useState(DISH_IMAGE_GALLERY[0].url);
  const [prodStation, setProdStation] = useState<ProductStation>('kitchen');
  const [prodIsCombo, setProdIsCombo] = useState(false);
  const [prodComboDraft, setProdComboDraft] = useState<ComboGroupDraft[]>([]);
  const [prodVariantsDraft, setProdVariantsDraft] = useState<VariantDraft[]>([]);
  const [prodModifiersDraft, setProdModifiersDraft] = useState<ModifierGroupDraft[]>([]);

  // Edit / Delete Product Modal
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editProdCategoryId, setEditProdCategoryId] = useState<number>(0);
  const [editProdName, setEditProdName] = useState('');
  const [editProdDesc, setEditProdDesc] = useState('');
  const [editProdPricePesos, setEditProdPricePesos] = useState('');
  const [editProdCostPesos, setEditProdCostPesos] = useState('');
  const [editProdIngredients, setEditProdIngredients] = useState('');
  const [editProdAllergens, setEditProdAllergens] = useState('');
  const [editProdPrepMinutes, setEditProdPrepMinutes] = useState('15');
  const [editProdImageUrl, setEditProdImageUrl] = useState('');
  const [editProdStation, setEditProdStation] = useState<ProductStation>('kitchen');
  const [editProdIsCombo, setEditProdIsCombo] = useState(false);
  const [editProdComboDraft, setEditProdComboDraft] = useState<ComboGroupDraft[]>([]);
  const [editProdVariantsDraft, setEditProdVariantsDraft] = useState<VariantDraft[]>([]);
  const [editProdModifiersDraft, setEditProdModifiersDraft] = useState<ModifierGroupDraft[]>([]);
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<number | null>(null);

  // Branches, Rooms, Tables & Printers
  const [selectedBranchId, setSelectedBranchId] = useState<number>(0);
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchAddress, setNewBranchAddress] = useState('');
  const [branchAddressInput, setBranchAddressInput] = useState('');
  const [branchLatInput, setBranchLatInput] = useState('');
  const [branchLngInput, setBranchLngInput] = useState('');
  const [branchCuisineTag, setBranchCuisineTag] = useState('Restaurante');
  const [branchDiscoveryBio, setBranchDiscoveryBio] = useState('');
  const [branchCoverImageUrl, setBranchCoverImageUrl] = useState('');
  const [branchFlashEnabled, setBranchFlashEnabled] = useState(false);
  const [branchFlashThreshold, setBranchFlashThreshold] = useState(40);
  const [branchFlashOfferLabel, setBranchFlashOfferLabel] = useState('2x1 en pintas');
  const [branchFlashDurationHours, setBranchFlashDurationHours] = useState(2);
  const [savingDiscoveryBranch, setSavingDiscoveryBranch] = useState(false);
  const [geocodingBranch, setGeocodingBranch] = useState(false);

  const activeBranch = useMemo(
    () => branches.find((b) => b.id === selectedBranchId) || branches[0] || null,
    [branches, selectedBranchId],
  );

  useEffect(() => {
    if (!activeBranch) return;
    setBranchAddressInput(activeBranch.address || '');
    setBranchLatInput(
      typeof activeBranch.latitude === 'number' ? String(activeBranch.latitude) : '',
    );
    setBranchLngInput(
      typeof activeBranch.longitude === 'number' ? String(activeBranch.longitude) : '',
    );
    setBranchCuisineTag(activeBranch.cuisineTag || 'Restaurante');
    setBranchDiscoveryBio(activeBranch.discoveryBio || '');
    setBranchCoverImageUrl(activeBranch.coverImageUrl || '');
    setBranchFlashEnabled(Boolean(activeBranch.flashHappyHourEnabled));
    setBranchFlashThreshold(
      typeof activeBranch.flashOccupancyThresholdPct === 'number'
        ? activeBranch.flashOccupancyThresholdPct
        : 40,
    );
    setBranchFlashOfferLabel(activeBranch.flashOfferLabel || '2x1 en pintas');
    setBranchFlashDurationHours(
      typeof activeBranch.flashDurationHours === 'number' ? activeBranch.flashDurationHours : 2,
    );
  }, [activeBranch]);
  const [roomName, setRoomName] = useState('');
  const [editingRoomId, setEditingRoomId] = useState<number | null>(null);
  const [editingRoomName, setEditingRoomName] = useState('');
  const [confirmDeleteRoomId, setConfirmDeleteRoomId] = useState<number | null>(null);

  const [tableRoomId, setTableRoomId] = useState<number>(0);
  const [tableCode, setTableCode] = useState('');
  const [tableSeats, setTableSeats] = useState('4');
  const [editingTableId, setEditingTableId] = useState<number | null>(null);
  const [editTableCode, setEditTableCode] = useState('');
  const [editTableSeats, setEditTableSeats] = useState('4');
  const [editTableRoomId, setEditTableRoomId] = useState<number>(0);
  const [confirmDeleteTableId, setConfirmDeleteTableId] = useState<number | null>(null);

  const [printerCfg, setPrinterCfg] = useState<PrinterConfig>(DEFAULT_PRINTER_CONFIG);
  const [savingPrinters, setSavingPrinters] = useState(false);

  // Reservations Form
  const [resTableId, setResTableId] = useState<number>(0);
  const [resCustomerName, setResCustomerName] = useState('');
  const [resCustomerPhone, setResCustomerPhone] = useState('');
  const [resPartySize, setResPartySize] = useState('2');
  const [resReservedFor, setResReservedFor] = useState(() => {
    const d = new Date(Date.now() + 60 * 60_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [resNotes, setResNotes] = useState('');

  // Staff Credentials Form
  const [staffDisplayName, setStaffDisplayName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('waiter');
  const [staffPin, setStaffPin] = useState('');
  const [editingPinStaff, setEditingPinStaff] = useState<StaffMembershipRow | null>(null);
  const [staffPinDraft, setStaffPinDraft] = useState('');
  const [savingPinStaff, setSavingPinStaff] = useState(false);
  const [editingPermsStaff, setEditingPermsStaff] = useState<StaffMembershipRow | null>(null);
  const [staffPermsDraft, setStaffPermsDraft] = useState<StaffPermissions | null>(null);
  const [savingPermsStaff, setSavingPermsStaff] = useState(false);
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<number | null>(null);
  const [generatedResetInfo, setGeneratedResetInfo] = useState<{
    email: string;
    code: string;
    expiresAt: string;
  } | null>(null);

  // Subscription, Entitlements & Onboarding State
  const [entitlements, setEntitlements] = useState<TenantEntitlements | null>(null);
  const [availablePlans, setAvailablePlans] = useState<SaasPlanRecord[]>([]);
  const [subInvoices, setSubInvoices] = useState<SubscriptionInvoiceRecord[]>([]);
  const [pendingPlanRequest, setPendingPlanRequest] = useState<PlanChangeRequestRecord | null>(null);
  const [planChangeRequests, setPlanChangeRequests] = useState<PlanChangeRequestRecord[]>([]);
  const [planRequestNotes, setPlanRequestNotes] = useState('');
  const [cancellingPlanReq, setCancellingPlanReq] = useState(false);
  const [ordersQrFilter, setOrdersQrFilter] = useState<'active' | 'all'>('active');
  const [busyBasicOrderId, setBusyBasicOrderId] = useState<number | null>(null);
  const [subBusy, setSubBusy] = useState(false);
  const [checkoutPlanCode, setCheckoutPlanCode] = useState<string>('Pro');
  const [checkoutCycle, setCheckoutCycle] = useState<BillingCycle>('monthly');
  const [checkoutGateway, setCheckoutGateway] = useState<
    'card_recurring' | 'mercadopago_saas' | 'transfer'
  >('card_recurring');
  const [checkoutCardLast4, setCheckoutCardLast4] = useState('4242');
  const [checkoutEmail, setCheckoutEmail] = useState('');
  const [subCheckoutUrl, setSubCheckoutUrl] = useState<string | null>(null);
  const [onboardingDismissBusy, setOnboardingDismissBusy] = useState(false);

  // AI Menu Importer & Zero Lock-in Export
  const [importModalOpen, setImportModalOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('openImport') === '1';
    }
    return false;
  });
  const [importKind, setImportKind] = useState<'image' | 'pdf' | 'csv_text'>('image');
  const [importText, setImportText] = useState('');
  const [importFileMime, setImportFileMime] = useState('');
  const [importBase64, setImportBase64] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importDraft, setImportDraft] = useState<ImportedMenuDraft | null>(null);
  const [importingAi, setImportingAi] = useState(false);
  const [committingImport, setCommittingImport] = useState(false);
  const [exportingData, setExportingData] = useState(false);

  const loadSubscriptionDetails = useCallback(async () => {
    if (!authToken || !activeMembership) return;
    try {
      const res = await fetch(`/api/admin/subscription?tenantId=${activeMembership.tenantId}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.entitlements) {
        const ent = data.entitlements as TenantEntitlements;
        setEntitlements(ent);
        if (!ent.plan.featuresJson.aiMenuImporter) {
          setImportModalOpen(false);
        }
        setStaffRole((prev) => {
          if (prev === 'waiter' && !ent.plan.featuresJson.waiterApp) return 'restaurant_admin';
          if (prev === 'kitchen' && !ent.plan.featuresJson.kitchenKds) return 'restaurant_admin';
          return prev;
        });
        setCheckoutPlanCode((prev) => prev || ent.plan.code);
        setCheckoutCycle(ent.billingCycle || 'monthly');
        setCheckoutEmail((prev) => prev || ent.billingEmail || authUser?.email || '');
      }
      if (Array.isArray(data.availablePlans)) {
        setAvailablePlans(data.availablePlans);
      }
      if (Array.isArray(data.invoices)) {
        setSubInvoices(data.invoices);
      }
      setPendingPlanRequest(data.pendingPlanRequest || null);
      if (Array.isArray(data.planChangeRequests)) {
        setPlanChangeRequests(data.planChangeRequests);
      }
    } catch {
      // Non-blocking background sync
    }
  }, [authToken, activeMembership, authUser?.email]);

  const loadCashier = useCallback(
    async (overrideRegId?: number | null, canAccessCash = true) => {
      if (!authToken || !activeMembership) return;
      try {
        const headers = { Authorization: `Bearer ${authToken}` };
        const regQuery =
          (overrideRegId ?? selectedRegisterId)
            ? `&registerId=${overrideRegId ?? selectedRegisterId}`
            : '';

        if (canAccessCash) {
          const cashRes = await fetch(`/api/admin/cash?tenantId=${activeMembership.tenantId}${regQuery}`, {
            headers,
          });
          if (cashRes.ok) {
            const data = await cashRes.json();
            setFiscalConfig(data.fiscalConfig || null);
            setOpenRegister(data.openRegister || null);
            setOpenRegisters(data.openRegisters || []);
            if (data.openRegister?.id) {
              setSelectedRegisterId(data.openRegister.id);
            }
            setClosedRegisters(data.closedRegisters || []);
            setCashMovements(data.movements || []);
            setInvoices(data.invoices || []);
            setFiscalClosures(data.fiscalClosures || []);
            setUnpaidOrders(data.unpaidOrders || []);
            setCashSummary(data.summary || null);
            saveOfflineCache(cashCacheKey(activeMembership.tenantId), {
              fiscalConfig: data.fiscalConfig || null,
              openRegister: data.openRegister || null,
              openRegisters: data.openRegisters || [],
              closedRegisters: data.closedRegisters || [],
              movements: data.movements || [],
              invoices: data.invoices || [],
              fiscalClosures: data.fiscalClosures || [],
              unpaidOrders: data.unpaidOrders || [],
              summary: data.summary || null,
            });
          } else if (cashRes.status !== 403 && cashRes.status !== 402) {
            const errBody = await cashRes.json().catch(() => ({}));
            throw new Error(errBody.error || 'Error cargando caja.');
          }
        } else {
          setFiscalConfig(null);
          setOpenRegister(null);
          setOpenRegisters([]);
          setClosedRegisters([]);
          setCashMovements([]);
          setInvoices([]);
          setFiscalClosures([]);
          setUnpaidOrders([]);
          setCashSummary(null);
        }
      } catch (err) {
        const isNetworkIssue =
          (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
        if (isNetworkIssue) {
          const cachedCash = readOfflineCache<{
            fiscalConfig?: FiscalConfig | null;
            openRegister?: CashRegister | null;
            openRegisters?: CashRegister[];
            closedRegisters?: CashRegister[];
            movements?: CashMovement[];
            invoices?: InvoiceRecord[];
            fiscalClosures?: FiscalClosureRecord[];
            unpaidOrders?: Order[];
            summary?: CashSummary | null;
          }>(cashCacheKey(activeMembership.tenantId));
          if (cachedCash?.data) {
            setFiscalConfig(cachedCash.data.fiscalConfig || null);
            setOpenRegister(cachedCash.data.openRegister || null);
            setOpenRegisters(cachedCash.data.openRegisters || []);
            setClosedRegisters(cachedCash.data.closedRegisters || []);
            setCashMovements(cachedCash.data.movements || []);
            setInvoices(cachedCash.data.invoices || []);
            setFiscalClosures(cachedCash.data.fiscalClosures || []);
            setUnpaidOrders(cachedCash.data.unpaidOrders || []);
            setCashSummary(cachedCash.data.summary || null);
            return;
          }
        }
        setErrorMsg(err instanceof Error ? err.message : 'Error cargando caja.');
      }
    },
    [authToken, activeMembership, selectedRegisterId],
  );

  const loadWorkspace = useCallback(async () => {
    if (!authToken || !activeMembership) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/staff/workspace?tenantId=${activeMembership.tenantId}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo cargar el panel.');
      }
      setTenant(data.tenant);
      if (data.entitlements) {
        setEntitlements(data.entitlements);
      }
      if (data.tenant?.printerConfigJson) {
        setPrinterCfg({ ...DEFAULT_PRINTER_CONFIG, ...data.tenant.printerConfigJson });
      }
      setBranches(data.branches || []);
      if (data.branches?.length > 0) {
        setSelectedBranchId((prev) =>
          data.branches.some((b: Branch) => b.id === prev) ? prev : data.branches[0].id,
        );
      }
      setDiningRooms(data.diningRooms || []);
      setTables(data.tables || []);
      setCategories(data.categories || []);
      setProducts(data.products || []);
      setOrders(data.orders || []);
      setStaff(data.staff || []);
      setReservations(data.reservations || []);
      setGuestFeedbacks(data.guestFeedbacks || []);
      setQrPaymentIntents(data.qrPaymentIntents || []);
      setAuditLogs(data.auditLogs || []);

      if (data.entitlements?.plan?.featuresJson?.offlineMenuCache !== false) {
        saveOfflineCache(workspaceCacheKey(activeMembership.tenantId), {
          tenant: data.tenant,
          entitlements: data.entitlements || null,
          branches: data.branches || [],
          diningRooms: data.diningRooms || [],
          tables: data.tables || [],
          categories: data.categories || [],
          products: data.products || [],
          orders: data.orders || [],
          staff: data.staff || [],
          reservations: data.reservations || [],
          guestFeedbacks: data.guestFeedbacks || [],
          qrPaymentIntents: data.qrPaymentIntents || [],
          auditLogs: data.auditLogs || [],
        });
      }

      const physicalTables = (data.tables || []).filter(
        (t: RestaurantTable) => t.code !== 'MOSTRADOR',
      );
      if (physicalTables.length > 0) {
        setResTableId((prev) =>
          physicalTables.some((t: RestaurantTable) => t.id === prev) ? prev : physicalTables[0].id,
        );
      } else {
        setResTableId(0);
      }

      if (data.categories?.length > 0) {
        setProdCategoryId((prev) =>
          data.categories.some((c: Category) => c.id === prev) ? prev : data.categories[0].id,
        );
      } else {
        setProdCategoryId(0);
      }

      if (data.diningRooms?.length > 0) {
        setTableRoomId((prev) =>
          data.diningRooms.some((r: DiningRoom) => r.id === prev) ? prev : data.diningRooms[0].id,
        );
      } else {
        setTableRoomId(0);
      }

      const canCash = data.entitlements
        ? Boolean(data.entitlements.plan?.featuresJson?.cashAndBilling) &&
          !data.entitlements.isSubscriptionBlocked
        : true;
      await Promise.all([loadCashier(undefined, canCash), loadSubscriptionDetails()]);
    } catch (err) {
      const isNetworkIssue =
        (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
      if (isNetworkIssue) {
        const cached = readOfflineCache<{
          tenant?: Tenant | null;
          entitlements?: TenantEntitlements | null;
          branches?: Branch[];
          diningRooms?: DiningRoom[];
          tables?: RestaurantTable[];
          categories?: Category[];
          products?: Product[];
          orders?: Order[];
          staff?: StaffMembershipRow[];
          reservations?: ReservationRecord[];
          guestFeedbacks?: GuestFeedbackRecord[];
          qrPaymentIntents?: QrPaymentIntentRecord[];
          auditLogs?: AuditEntry[];
        }>(workspaceCacheKey(activeMembership.tenantId));
        if (cached?.data && cached.data.entitlements?.plan?.featuresJson?.offlineMenuCache !== false) {
          if (cached.data.tenant) {
            setTenant(cached.data.tenant);
            if (cached.data.tenant.printerConfigJson) {
              setPrinterCfg({ ...DEFAULT_PRINTER_CONFIG, ...cached.data.tenant.printerConfigJson });
            }
          }
          if (cached.data.entitlements) setEntitlements(cached.data.entitlements);
          setBranches(cached.data.branches || []);
          setDiningRooms(cached.data.diningRooms || []);
          setTables(cached.data.tables || []);
          setCategories(cached.data.categories || []);
          setProducts(cached.data.products || []);
          setOrders(cached.data.orders || []);
          setStaff(cached.data.staff || []);
          setReservations(cached.data.reservations || []);
          setGuestFeedbacks(cached.data.guestFeedbacks || []);
          setQrPaymentIntents(cached.data.qrPaymentIntents || []);
          setAuditLogs(cached.data.auditLogs || []);

          const cachedCash = readOfflineCache<{
            fiscalConfig?: FiscalConfig | null;
            openRegister?: CashRegister | null;
            openRegisters?: CashRegister[];
            closedRegisters?: CashRegister[];
            movements?: CashMovement[];
            invoices?: InvoiceRecord[];
            fiscalClosures?: FiscalClosureRecord[];
            unpaidOrders?: Order[];
            summary?: CashSummary | null;
          }>(cashCacheKey(activeMembership.tenantId));
          if (cachedCash?.data) {
            setFiscalConfig(cachedCash.data.fiscalConfig || null);
            setOpenRegister(cachedCash.data.openRegister || null);
            setOpenRegisters(cachedCash.data.openRegisters || []);
            setClosedRegisters(cachedCash.data.closedRegisters || []);
            setCashMovements(cachedCash.data.movements || []);
            setInvoices(cachedCash.data.invoices || []);
            setFiscalClosures(cachedCash.data.fiscalClosures || []);
            setUnpaidOrders(cachedCash.data.unpaidOrders || []);
            setCashSummary(cachedCash.data.summary || null);
          }
          setFeedbackMsg(
            `Sin internet (copia ${formatCachedTime(cached.savedAt)}): podés seguir cobrando Ticket X, cargando movimientos de caja y viendo la carta.`,
          );
          return;
        }
      }
      setErrorMsg(err instanceof Error ? err.message : 'Error cargando administración.');
    } finally {
      setLoading(false);
    }
  }, [authToken, activeMembership, loadCashier, loadSubscriptionDetails, onLogout]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useWebSocketRoom({
    mode: 'staff',
    authToken,
    tenantId: activeMembership?.tenantId || null,
    scope: 'tenant',
    onEvent: (event, payload) => {
      if (event === 'ws:ready') {
        if ((payload as { reconnected?: boolean } | null)?.reconnected) {
          void loadWorkspace();
        }
        return;
      }
      if (event === 'plan:updated' && payload) {
        const updatedPlan = payload as SaasPlanRecord;
        setAvailablePlans((prev) =>
          prev.some((p) => p.id === updatedPlan.id)
            ? prev
                .map((p) => (p.id === updatedPlan.id ? updatedPlan : p))
                .filter((p) => p.isActive)
            : prev,
        );
        void loadSubscriptionDetails();
        return;
      }
      if (event === 'saas:version_updated' && payload) {
        const info = payload as {
          systemVersion?: string;
          systemVersionNotes?: string;
          systemVersionUpdatedAt?: string;
        };
        setEntitlements((prev) =>
          prev
            ? {
                ...prev,
                systemVersion: info.systemVersion || prev.systemVersion,
                systemVersionNotes:
                  info.systemVersionNotes !== undefined
                    ? info.systemVersionNotes
                    : prev.systemVersionNotes,
                systemVersionUpdatedAt:
                  info.systemVersionUpdatedAt || prev.systemVersionUpdatedAt,
              }
            : prev,
        );
        return;
      }
      if (event === 'tenant:version_updated' && payload) {
        const info = payload as { appVersion?: string; systemVersion?: string };
        if (info.appVersion) {
          setTenant((prev) => (prev ? { ...prev, appVersion: info.appVersion } : prev));
          setEntitlements((prev) =>
            prev
              ? {
                  ...prev,
                  appVersion: info.appVersion,
                  systemVersion: info.systemVersion || prev.systemVersion,
                }
              : prev,
          );
        }
        return;
      }
      if (event === 'antifraud:alert' && payload) {
        const alert = payload as {
          type?: string;
          actorEmail?: string;
          orderId?: number;
          invoiceNumber?: string;
          reason?: string;
        };
        setFeedbackMsg(
          `Alerta antifraude: ${alert.actorEmail || 'Operador'} ejecutó operación autorizada${
            alert.orderId
              ? ` en pedido #${alert.orderId}`
              : alert.invoiceNumber
                ? ` en comprobante ${alert.invoiceNumber}`
                : ''
          }${alert.reason ? ` (${alert.reason})` : ''}.`,
        );
      }
      if (
        event === 'brain:updated' ||
        event === 'table:status_changed' ||
        event === 'order:created' ||
        event === 'order:status_changed' ||
        event === 'menu:updated' ||
        event === 'flash_offers:updated' ||
        event === 'tenant:updated'
      ) {
        setBrainRefreshSignal((n) => n + 1);
      }
      void loadWorkspace();
    },
  });

  const { queueItems: offlineQueueItems } = useOfflineSyncQueue({
    tenantId: activeMembership?.tenantId || null,
    authToken,
    onFlushed: async (syncedCount) => {
      setFeedbackMsg(
        `Conexión restablecida: se sincronizaron ${syncedCount} ${
          syncedCount === 1 ? 'operación pendiente' : 'operaciones pendientes'
        } con el servidor.`,
      );
      await loadWorkspace();
    },
  });

  const effectiveUnpaidOrders = useMemo(() => {
    if (!activeMembership) return unpaidOrders;
    const mergedUnpaid = mergeOfflineQueueIntoOrders(unpaidOrders, activeMembership.tenantId);
    const mergedWorkspaceOrders = mergeOfflineQueueIntoOrders(orders, activeMembership.tenantId);
    const seenIds = new Set(mergedUnpaid.map((o) => o.id));
    const combined = [...mergedUnpaid];
    for (const o of mergedWorkspaceOrders) {
      if (
        o.id < 0 &&
        !seenIds.has(o.id) &&
        o.status !== 'Cancelled' &&
        o.status !== 'Rejected'
      ) {
        seenIds.add(o.id);
        combined.unshift(o);
      }
    }
    return combined.filter((o) => o.paymentStatus !== 'paid');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unpaidOrders, orders, activeMembership, offlineQueueItems]);

  const effectiveCashMovements = useMemo(() => {
    if (!activeMembership) return cashMovements;
    const existingIds = new Set(cashMovements.map((m) => m.id));
    const queued = offlineQueueItems.flatMap((it) =>
      it.kind === 'cash_movement' &&
      it.payload.optimisticMovement &&
      !existingIds.has(it.payload.optimisticMovement.id)
        ? [it.payload.optimisticMovement]
        : [],
    );
    return [...queued, ...cashMovements];
  }, [activeMembership, cashMovements, offlineQueueItems]);

  const effectiveInvoices = useMemo(() => {
    if (!activeMembership) return invoices;
    const existingIds = new Set(invoices.map((i) => i.id));
    const queued = offlineQueueItems.flatMap((it) =>
      it.kind === 'cash_invoice' &&
      it.payload.optimisticInvoice &&
      !existingIds.has(it.payload.optimisticInvoice.id)
        ? [it.payload.optimisticInvoice]
        : [],
    );
    return [...queued, ...invoices];
  }, [activeMembership, invoices, offlineQueueItems]);

  const handleOfflineMovementRecorded = useCallback(
    (movement: CashMovement) => {
      setCashMovements((prev) => [movement, ...prev]);
      setCashSummary((prev) => {
        if (!prev) return prev;
        const isIncome = movement.type === 'income';
        const isCash = movement.paymentMethod === 'cash';
        return {
          ...prev,
          cashInCents: isIncome && isCash ? prev.cashInCents + movement.amountCents : prev.cashInCents,
          totalIncomeCents: isIncome ? prev.totalIncomeCents + movement.amountCents : prev.totalIncomeCents,
          cashExpenseCents: !isIncome && isCash ? prev.cashExpenseCents + movement.amountCents : prev.cashExpenseCents,
          totalExpenseCents: !isIncome ? prev.totalExpenseCents + movement.amountCents : prev.totalExpenseCents,
          expectedCashCents: isCash
            ? prev.expectedCashCents + (isIncome ? movement.amountCents : -movement.amountCents)
            : prev.expectedCashCents,
        };
      });
    },
    [],
  );

  const handleOfflineInvoiceIssued = useCallback(
    (invoice: InvoiceRecord, paidOrderIds: number[]) => {
      setInvoices((prev) => [invoice, ...prev]);
      if (paidOrderIds.length > 0) {
        const paidSet = new Set(paidOrderIds);
        setUnpaidOrders((prev) => prev.filter((o) => !paidSet.has(o.id)));
        setOrders((prev) =>
          prev.map((o) => (paidSet.has(o.id) ? { ...o, paymentStatus: 'paid' } : o)),
        );
      }
      setCashSummary((prev) => {
        if (!prev) return prev;
        let cashDelta = 0;
        let cardDelta = 0;
        let transferDelta = 0;
        let mpDelta = 0;
        let otherDelta = 0;
        for (const p of invoice.paymentsJson) {
          if (p.method === 'cash') cashDelta += p.amountCents;
          else if (p.method === 'card') cardDelta += p.amountCents;
          else if (p.method === 'transfer') transferDelta += p.amountCents;
          else if (p.method === 'mercadopago') mpDelta += p.amountCents;
          else otherDelta += p.amountCents;
        }
        return {
          ...prev,
          cashInCents: prev.cashInCents + cashDelta,
          cardInCents: prev.cardInCents + cardDelta,
          transferInCents: prev.transferInCents + transferDelta,
          mercadoPagoInCents: prev.mercadoPagoInCents + mpDelta,
          otherInCents: prev.otherInCents + otherDelta,
          totalIncomeCents: prev.totalIncomeCents + invoice.totalCents,
          expectedCashCents: prev.expectedCashCents + cashDelta,
          tipsTotalCents: prev.tipsTotalCents + invoice.tipCents,
          discountsTotalCents: prev.discountsTotalCents + invoice.discountCents,
          netSalesCents: prev.netSalesCents + invoice.netAmountCents,
          grossSalesCents: prev.grossSalesCents + invoice.totalCents,
          invoicesCount: prev.invoicesCount + 1,
        };
      });
    },
    [],
  );

  if (!authToken || !authUser) {
    return (
      <RestaurantLoginGate
        title="Admin Restaurante & Caja"
        subtitle="Ingresá con el correo y contraseña asignados a tu restaurante para gestionar carta, mesas QR, equipo y caja."
        onLogin={onLogin}
        onDemoEntered={(demo) => {
          onSwitchSession?.(demo.token, demo.user, demo.memberships);
          setSelectedTenantId(demo.tenantId);
        }}
        errorMessage={authError}
      />
    );
  }

  if (!activeMembership) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
          <Store className="mx-auto h-9 w-9 text-slate-400" />
          <h1 className="mt-3 text-lg font-extrabold text-slate-900">
            Sin permisos de Administrador
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Tu usuario <strong className="font-mono text-xs">{authUser.email}</strong> no tiene perfil de{' '}
            Administrador asignado. Podés ingresar a{' '}
            <a href="/waiter" className="font-semibold text-blue-700 underline">App Mozos</a> o{' '}
            <a href="/kitchen" className="font-semibold text-blue-700 underline">Cocina</a>.
          </p>
          <button
            type="button"
            onClick={onLogout}
            className="mt-5 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${authToken}`,
    'x-tenant-id': String(activeMembership.tenantId),
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/categories', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tenantId: activeMembership.tenantId, name: catName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error creando categoría.');
      setCategories((prev) => [...prev, data.category]);
      setProdCategoryId(data.category.id);
      setCatName('');
      setFeedbackMsg(`Categoría "${data.category.name}" creada.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creando categoría.');
    }
  };

  const handleUpdateCategory = async (categoryId: number) => {
    if (!editingCatName.trim()) return;
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/categories/${categoryId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ name: editingCatName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error editando categoría.');
      setCategories((prev) => prev.map((c) => (c.id === categoryId ? data.category : c)));
      setEditingCatId(null);
      setFeedbackMsg(`Categoría actualizada a "${data.category.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error editando categoría.');
    }
  };

  const handleDeleteCategory = async (categoryId: number) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/categories/${categoryId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error eliminando categoría.');
      setCategories((prev) => prev.filter((c) => c.id !== categoryId));
      setConfirmDeleteCatId(null);
      setFeedbackMsg('Categoría eliminada.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error eliminando categoría.');
    }
  };

  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/products', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          categoryId: prodCategoryId || categories[0]?.id,
          name: prodName.trim(),
          description: prodDesc.trim(),
          pricePesos: Number(prodPricePesos),
          ingredients: prodIngredients
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          allergens: prodAllergens
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          prepMinutes: Number(prodPrepMinutes) || 15,
          imageUrl: prodImageUrl.trim(),
          station: prodStation,
          isCombo: prodIsCombo,
          comboGroupsJson: prodIsCombo ? fromComboDrafts(prodComboDraft, products) : [],
          variantsJson: fromVariantDrafts(prodVariantsDraft),
          modifierGroupsJson: fromModifierDrafts(prodModifiersDraft),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error creando plato.');
      setProducts((prev) => [...prev, data.product]);
      setProdName('');
      setProdDesc('');
      setProdPricePesos('');
      setProdIngredients('');
      setProdAllergens('');
      setProdStation('kitchen');
      setProdIsCombo(false);
      setProdComboDraft([]);
      setProdVariantsDraft([]);
      setProdModifiersDraft([]);
      setFeedbackMsg(`Plato "${data.product.name}" guardado en la carta.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creando plato.');
    }
  };

  const openEditProductModal = (prod: Product) => {
    setEditingProduct(prod);
    setEditProdCategoryId(prod.categoryId);
    setEditProdName(prod.name);
    setEditProdDesc(prod.description || '');
    setEditProdPricePesos(String(Math.round(prod.priceCents / 100)));
    setEditProdCostPesos(
      prod.costCents && prod.costCents > 0 ? String(Math.round(prod.costCents / 100)) : '',
    );
    setEditProdIngredients((prod.ingredientsJson || []).join(', '));
    setEditProdAllergens((prod.allergensJson || []).join(', '));
    setEditProdPrepMinutes(String(prod.prepMinutes || 15));
    setEditProdImageUrl(prod.imageUrl || '');
    setEditProdStation(prod.station === 'bar' ? 'bar' : 'kitchen');
    setEditProdIsCombo(Boolean(prod.isCombo));
    setEditProdComboDraft(toComboDrafts(prod.comboGroupsJson || []));
    setEditProdVariantsDraft(toVariantDrafts(prod.variantsJson || []));
    setEditProdModifiersDraft(toModifierDrafts(prod.modifierGroupsJson || []));
  };

  const handleSaveEditedProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch(`/api/admin/products/${editingProduct.id}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          categoryId: editProdCategoryId,
          name: editProdName.trim(),
          description: editProdDesc.trim(),
          pricePesos: Number(editProdPricePesos),
          costPesos: editProdCostPesos.trim() !== '' ? Number(editProdCostPesos) : undefined,
          ingredients: editProdIngredients
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          allergens: editProdAllergens
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          prepMinutes: Number(editProdPrepMinutes) || 15,
          imageUrl: editProdImageUrl.trim(),
          station: editProdStation,
          isCombo: editProdIsCombo,
          comboGroupsJson: editProdIsCombo ? fromComboDrafts(editProdComboDraft, products) : [],
          variantsJson: fromVariantDrafts(editProdVariantsDraft),
          modifierGroupsJson: fromModifierDrafts(editProdModifiersDraft),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error actualizando plato.');
      setProducts((prev) => prev.map((p) => (p.id === editingProduct.id ? data.product : p)));
      setEditingProduct(null);
      setFeedbackMsg(`Plato "${data.product.name}" actualizado correctamente.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando plato.');
    }
  };

  const handleDeleteProduct = async (productId: number) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/products/${productId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error eliminando plato.');
      setProducts((prev) => prev.filter((p) => p.id !== productId));
      setConfirmDeleteProdId(null);
      setFeedbackMsg('Plato eliminado de la carta.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error eliminando plato.');
    }
  };

  const handleToggleProduct = async (productId: number, nextAvailable: boolean) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/products/${productId}/availability`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          isAvailable: nextAvailable,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error actualizando disponibilidad.');
      setProducts((prev) => prev.map((p) => (p.id === productId ? data.product : p)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando producto.');
    }
  };

  const handleToggleProductAiPromote = async (productId: number, nextPromote: boolean) => {
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/admin/products/${productId}/ai-promote?tenantId=${activeMembership.tenantId}`,
        {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({
            tenantId: activeMembership.tenantId,
            isAiPromoted: nextPromote,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar el impulso en Mozo IA.');
      setProducts((prev) => prev.map((p) => (p.id === productId ? data.product : p)));
      setFeedbackMsg(
        nextPromote
          ? `"${data.product.name}" impulsado prioritariamente en Mozo IA.`
          : `Impulso en Mozo IA desactivado para "${data.product.name}".`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando impulso IA.');
    }
  };

  const handleSelectImportFile = (file: File | null) => {
    if (!file) return;
    setImportFileName(file.name);
    if (file.type === 'text/csv' || file.name.toLowerCase().endsWith('.csv') || file.type === 'text/plain') {
      const reader = new FileReader();
      reader.onload = () => {
        setImportKind('csv_text');
        setImportText(typeof reader.result === 'string' ? reader.result : '');
        setImportBase64('');
        setImportFileMime('text/csv');
      };
      reader.readAsText(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = dataUrl.indexOf(',');
      const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      const mime = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
      setImportKind(mime.includes('pdf') ? 'pdf' : 'image');
      setImportFileMime(mime);
      setImportBase64(b64);
    };
    reader.readAsDataURL(file);
  };

  const handleRunAiMenuImport = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setImportingAi(true);
    try {
      const res = await fetch(`/api/admin/ai/import-menu?tenantId=${activeMembership.tenantId}`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          kind: importKind,
          mimeType: importFileMime || undefined,
          base64Data: importKind !== 'csv_text' ? importBase64 : undefined,
          rawText: importKind === 'csv_text' ? importText : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo procesar la carta con IA.');
      setImportDraft(data.draft);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error analizando carta con IA.');
    } finally {
      setImportingAi(false);
    }
  };

  const handleCommitImportedMenu = async () => {
    if (!importDraft) return;
    setCommittingImport(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/admin/ai/import-menu/commit?tenantId=${activeMembership.tenantId}`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            tenantId: activeMembership.tenantId,
            categories: importDraft.categories,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar la carta importada.');
      setImportModalOpen(false);
      setImportDraft(null);
      setImportText('');
      setImportBase64('');
      setImportFileName('');
      setFeedbackMsg(
        `Carta importada: ${data.createdCategoriesCount || 0} categorías nuevas y ${data.createdProductsCount || 0} platos cargados.`,
      );
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando carta importada.');
    } finally {
      setCommittingImport(false);
    }
  };

  const handleExportPortableData = async () => {
    setExportingData(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/admin/export-portable-data?tenantId=${activeMembership.tenantId}`,
        { headers: { Authorization: `Bearer ${authToken}` } },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo exportar la información.');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `siberica-export-${tenant?.slug || activeMembership.tenantId}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedbackMsg(
        'Archivo de exportación descargado (Carta, Insumos, Recetas y Clientes). Garantía de salida sin fricción.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error exportando datos.');
    } finally {
      setExportingData(false);
    }
  };

  const handleCreateBranch = async (e: FormEvent) => {
    e.preventDefault();
    if (!newBranchName.trim()) return;
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/branches', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          name: newBranchName.trim(),
          address: newBranchAddress.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error creando sucursal.');
      setBranches((prev) => [...prev, data.branch]);
      setSelectedBranchId(data.branch.id);
      setNewBranchName('');
      setNewBranchAddress('');
      setFeedbackMsg(`Sucursal "${data.branch.name}" creada.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creando sucursal.');
    }
  };

  const handleToggleBranchOpenNow = async (branchId: number, nextOpen: boolean) => {
    setSavingDiscoveryBranch(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch(`/api/admin/branches/${branchId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ tenantId: activeMembership.tenantId, isOpenNow: nextOpen }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cambiar el estado del local.');
      setBranches((prev) => prev.map((b) => (b.id === branchId ? data.branch : b)));
      setFeedbackMsg(
        nextOpen
          ? `"${data.branch.name}" marcado como ABIERTO y visible en SIBERICA Go.`
          : `"${data.branch.name}" marcado como CERRADO en SIBERICA Go.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error cambiando estado del local.');
    } finally {
      setSavingDiscoveryBranch(false);
    }
  };

  const handleGeocodeBranchAddress = async () => {
    if (!activeBranch) return;
    const addr = branchAddressInput.trim();
    if (addr.length < 3) {
      setErrorMsg('Ingresá una dirección completa para ubicar en el mapa.');
      return;
    }
    setGeocodingBranch(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch(`/api/admin/branches/${activeBranch.id}/geocode`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tenantId: activeMembership.tenantId, address: addr }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo geocodificar la dirección.');
      }
      setBranchLatInput(String(data.latitude));
      setBranchLngInput(String(data.longitude));
      if (data.formattedAddress) {
        setBranchAddressInput(String(data.formattedAddress));
      }
      setFeedbackMsg(
        `Coordenadas ubicadas gratis con OpenStreetMap (${data.latitude}, ${data.longitude}). Podés ajustar el pin en el mapa y guardar.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error ubicando dirección.');
    } finally {
      setGeocodingBranch(false);
    }
  };

  const handleUseCurrentGpsForBranch = () => {
    setErrorMsg(null);
    if (!('geolocation' in navigator)) {
      setErrorMsg('Tu navegador no soporta geolocalización GPS.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1_000_000) / 1_000_000;
        const lng = Math.round(pos.coords.longitude * 1_000_000) / 1_000_000;
        setBranchLatInput(String(lat));
        setBranchLngInput(String(lng));
        setFeedbackMsg(`GPS detectado (${lat}, ${lng}). Recordá guardar la ubicación.`);
      },
      () => {
        setErrorMsg('No se pudo obtener permiso GPS del navegador.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleSaveBranchDiscovery = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeBranch) return;
    setSavingDiscoveryBranch(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const parsedLat = branchLatInput.trim() === '' ? null : Number(branchLatInput.trim());
      const parsedLng = branchLngInput.trim() === '' ? null : Number(branchLngInput.trim());
      if (parsedLat !== null && !Number.isFinite(parsedLat)) {
        throw new Error('Latitud inválida.');
      }
      if (parsedLng !== null && !Number.isFinite(parsedLng)) {
        throw new Error('Longitud inválida.');
      }
      const res = await fetch(`/api/admin/branches/${activeBranch.id}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          address: branchAddressInput.trim(),
          latitude: parsedLat,
          longitude: parsedLng,
          cuisineTag: branchCuisineTag.trim(),
          discoveryBio: branchDiscoveryBio.trim(),
          coverImageUrl: branchCoverImageUrl.trim(),
          ...(features?.flashOffers || features?.promotionsAndCoupons
            ? {
                flashHappyHourEnabled: branchFlashEnabled,
                flashOccupancyThresholdPct: branchFlashThreshold,
                flashOfferLabel: branchFlashOfferLabel.trim(),
                flashDurationHours: branchFlashDurationHours,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar la ubicación.');
      setBranches((prev) => prev.map((b) => (b.id === activeBranch.id ? data.branch : b)));
      setFeedbackMsg(`Perfil y ubicación de "${data.branch.name}" guardados para SIBERICA Go.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando ubicación.');
    } finally {
      setSavingDiscoveryBranch(false);
    }
  };

  const handleCreateRoom = async (e: FormEvent) => {
    e.preventDefault();
    const targetBranch = selectedBranchId || branches[0]?.id;
    if (!roomName.trim() || !targetBranch) return;
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/dining-rooms', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          branchId: targetBranch,
          name: roomName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error creando sala.');
      setDiningRooms((prev) => [...prev, data.room]);
      setTableRoomId(data.room.id);
      setRoomName('');
      setFeedbackMsg(`Sala "${data.room.name}" creada.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creando sala.');
    }
  };

  const handleUpdateRoom = async (roomId: number) => {
    if (!editingRoomName.trim()) return;
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/dining-rooms/${roomId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ name: editingRoomName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error editando sala.');
      setDiningRooms((prev) => prev.map((r) => (r.id === roomId ? data.room : r)));
      setEditingRoomId(null);
      setFeedbackMsg(`Sala renombrada a "${data.room.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error editando sala.');
    }
  };

  const handleDeleteRoom = async (roomId: number) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/dining-rooms/${roomId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error eliminando sala.');
      setDiningRooms((prev) => prev.filter((r) => r.id !== roomId));
      setConfirmDeleteRoomId(null);
      setFeedbackMsg('Sala eliminada.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error eliminando sala.');
    }
  };

  const handleCreateTable = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/tables', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          diningRoomId: tableRoomId || diningRooms[0]?.id,
          code: tableCode.trim(),
          seats: Number(tableSeats) || 4,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error creando mesa.');
      setTables((prev) => [...prev, data.table]);
      setTableCode('');
      setFeedbackMsg(`Mesa ${data.table.code} creada con código QR único.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creando mesa.');
    }
  };

  const handleUpdateTable = async (tableId: number) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/tables/${tableId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          code: editTableCode.trim(),
          seats: Number(editTableSeats) || 4,
          diningRoomId: editTableRoomId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error editando mesa.');
      setTables((prev) => prev.map((t) => (t.id === tableId ? data.table : t)));
      setEditingTableId(null);
      setFeedbackMsg(`Mesa ${data.table.code} actualizada.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error editando mesa.');
    }
  };

  const handleDeleteTable = async (tableId: number) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/tables/${tableId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error eliminando mesa.');
      setTables((prev) => prev.filter((t) => t.id !== tableId));
      setConfirmDeleteTableId(null);
      setFeedbackMsg('Mesa eliminada.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error eliminando mesa.');
    }
  };

  const handleSavePrinters = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPrinters(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/printer-settings', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify(printerCfg),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando impresoras.');
      setTenant(data.tenant);
      setFeedbackMsg('Configuración de impresoras térmicas guardada correctamente.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando impresoras.');
    } finally {
      setSavingPrinters(false);
    }
  };

  const handleTestPrinter = async (station: 'kitchen' | 'bar') => {
    setErrorMsg(null);
    try {
      const bytes = buildKitchenTicketEscPos({
        tenantName: tenant?.name || activeMembership.tenantName,
        station,
        orderId: 999,
        tableCode: 'TEST',
        createdAt: new Date().toISOString(),
        items: [
          {
            id: 'test-1',
            productId: 1,
            productName: station === 'bar' ? 'Café Espresso Doble (Prueba)' : 'Bife de Chorizo (Prueba)',
            variantName: null,
            notes: '',
            quantity: 1,
            unitPriceCents: 0,
            lineTotalCents: 0,
            modifiersSummary: ['Ticket de prueba térmica'],
            station,
          },
        ],
        paperWidthMm: printerCfg.paperWidthMm,
      });
      const mode = station === 'bar' ? printerCfg.barMode : printerCfg.kitchenMode;
      if (mode === 'tcp') {
        const res = await fetch('/api/staff/print-escpos', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ station, rawBase64: bytesToBase64(bytes) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error en prueba de red.');
        setFeedbackMsg(`Prueba enviada por red a ${data.host}:${data.port}.`);
      } else if (mode === 'serial') {
        const res = await sendEscPosOverWebSerial(bytes, true);
        if (!res.printed) throw new Error(res.reason || 'Error en prueba USB.');
        setFeedbackMsg(`Ticket de prueba enviado por USB (${station}).`);
      } else {
        window.print();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo probar la impresora.');
    }
  };

  const handleSaveStaffCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          displayName: staffDisplayName.trim(),
          email: staffEmail.trim(),
          password: staffPassword,
          role: staffRole,
          pin: staffPin.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando usuario.');
      setStaff((prev) => {
        const idx = prev.findIndex((s) => s.id === data.membership.id);
        if (idx >= 0) return prev.map((s) => (s.id === data.membership.id ? data.membership : s));
        return [...prev, data.membership];
      });
      setStaffDisplayName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffPin('');
      setFeedbackMsg(`Credenciales guardadas correctamente para ${data.membership.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando usuario.');
    }
  };

  const handleSaveStaffPin = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPinStaff) return;
    setSavingPinStaff(true);
    setErrorMsg(null);
    try {
      const cleaned = staffPinDraft.trim();
      const res = await fetch(`/api/admin/staff/${editingPinStaff.id}/pin`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ pin: cleaned.length > 0 ? cleaned : null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando PIN rápido.');
      setStaff((prev) => prev.map((s) => (s.id === editingPinStaff.id ? data.membership : s)));
      setFeedbackMsg(
        cleaned
          ? `PIN rápido actualizado para ${editingPinStaff.email}.`
          : `PIN rápido removido para ${editingPinStaff.email}.`,
      );
      setEditingPinStaff(null);
      setStaffPinDraft('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando PIN rápido.');
    } finally {
      setSavingPinStaff(false);
    }
  };

  const handleSaveStaffPermissions = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPermsStaff || !staffPermsDraft) return;
    setSavingPermsStaff(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/staff/${editingPermsStaff.id}/permissions`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ permissions: staffPermsDraft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando permisos antifraude.');
      setStaff((prev) => prev.map((s) => (s.id === editingPermsStaff.id ? data.membership : s)));
      setFeedbackMsg(`Permisos antifraude actualizados para ${editingPermsStaff.email}.`);
      setEditingPermsStaff(null);
      setStaffPermsDraft(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando permisos antifraude.');
    } finally {
      setSavingPermsStaff(false);
    }
  };

  const handleToggleStaffStatus = async (membership: StaffMembershipRow) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/staff/${membership.id}/status`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ isActive: !membership.isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error cambiando estado.');
      setStaff((prev) => prev.map((s) => (s.id === membership.id ? data.membership : s)));
      setFeedbackMsg(
        `${membership.email} quedó ${data.membership.isActive ? 'activo' : 'desactivado'}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando integrante.');
    }
  };

  const handleDeleteStaff = async (membershipId: number) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/staff/${membershipId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error eliminando integrante.');
      setStaff((prev) => prev.filter((s) => s.id !== membershipId));
      setConfirmDeleteStaffId(null);
      setFeedbackMsg('Integrante eliminado del equipo.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error eliminando integrante.');
    }
  };

  const handleGenerateResetCode = async (membershipId: number) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/staff/${membershipId}/reset-code`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error generando código.');
      setGeneratedResetInfo({
        email: data.email,
        code: data.code,
        expiresAt: data.expiresAt,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando código de recuperación.');
    }
  };

  const handleCreateReservation = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/reservations', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          tableId: resTableId || tables[0]?.id,
          customerName: resCustomerName.trim(),
          customerPhone: resCustomerPhone.trim(),
          partySize: Number(resPartySize) || 2,
          reservedFor: resReservedFor,
          notes: resNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error creando reserva.');
      setReservations((prev) => [data.reservation, ...prev]);
      if (data.table) {
        setTables((prev) => prev.map((t) => (t.id === data.table.id ? data.table : t)));
      }
      setResCustomerName('');
      setResCustomerPhone('');
      setResNotes('');
      setFeedbackMsg(
        `Reserva confirmada para ${data.reservation.customerName} en Mesa ${data.reservation.tableCode}. La mesa quedó marcada como Reservada.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creando reserva.');
    }
  };

  const handleUpdateReservationStatus = async (
    reservationId: number,
    status: ReservationStatus,
  ) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch(`/api/admin/reservations/${reservationId}/status`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ tenantId: activeMembership.tenantId, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error actualizando reserva.');
      setReservations((prev) => prev.map((r) => (r.id === reservationId ? data.reservation : r)));
      if (data.table) {
        setTables((prev) => prev.map((t) => (t.id === data.table.id ? data.table : t)));
      }
      setFeedbackMsg(
        status === 'seated'
          ? `Cliente sentado en Mesa ${data.reservation.tableCode}. Ya puede escanear el QR para pedir.`
          : `Reserva #${reservationId} actualizada y estado de mesa sincronizado.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando reserva.');
    }
  };

  const handleBasicOrderStatus = async (orderId: number, status: OrderStatus) => {
    setBusyBasicOrderId(orderId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/staff/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ tenantId: activeMembership.tenantId, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar el pedido.');
      setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando pedido.');
    } finally {
      setBusyBasicOrderId(null);
    }
  };

  const handleMarkOrderPaidBasic = async (orderId: number, paymentStatus: 'paid' | 'unpaid') => {
    setBusyBasicOrderId(orderId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/mark-paid-basic`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ tenantId: activeMembership.tenantId, paymentStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar el cobro.');
      setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
      setFeedbackMsg(
        `Pedido #${orderId} marcado como ${paymentStatus === 'paid' ? 'Cobrado' : 'Pendiente de cobro'}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando estado de cobro.');
    } finally {
      setBusyBasicOrderId(null);
    }
  };

  const handleOnboardingProgress = async (step?: number, completed?: boolean) => {
    setOnboardingDismissBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/onboarding/progress', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ tenantId: activeMembership.tenantId, step, completed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error actualizando guía inicial.');
      if (data.tenant) setTenant(data.tenant);
      if (data.entitlements) setEntitlements(data.entitlements);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando guía.');
    } finally {
      setOnboardingDismissBusy(false);
    }
  };

  const handleCheckoutSubscription = async (e: FormEvent) => {
    e.preventDefault();
    setSubBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    setSubCheckoutUrl(null);
    try {
      const res = await fetch('/api/admin/subscription/checkout', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          planCode: checkoutPlanCode,
          billingCycle: checkoutCycle,
          paymentGateway: checkoutGateway,
          cardLast4: checkoutGateway === 'card_recurring' ? checkoutCardLast4 : undefined,
          billingEmail: checkoutEmail.trim() || authUser.email,
          autoRenew: true,
          notes: planRequestNotes.trim() || undefined,
          appOriginUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo procesar el cobro de suscripción.');

      if (data.pendingApproval) {
        if (data.planChangeRequest) {
          setPendingPlanRequest(data.planChangeRequest as PlanChangeRequestRecord);
        }
        setPlanRequestNotes('');
        setFeedbackMsg(
          `Solicitud enviada al Owner SaaS para cambiar a Plan ${checkoutPlanCode}. Tu plan actual (${entitlements?.plan.name || tenant?.plan}) seguirá vigente hasta que el Owner la confirme.`,
        );
        await loadSubscriptionDetails();
        return;
      }

      if (data.tenant) setTenant(data.tenant);
      if (data.entitlements) setEntitlements(data.entitlements);
      if (data.invoice) setSubInvoices((prev) => [data.invoice, ...prev]);
      const safeUrl =
        typeof data.checkoutUrl === 'string' && data.checkoutUrl.startsWith('https://')
          ? data.checkoutUrl
          : null;
      if (safeUrl) {
        setSubCheckoutUrl(safeUrl);
        setFeedbackMsg(
          `Link de débito automático generado para Plan ${data.entitlements?.plan?.name || checkoutPlanCode}. Completá la autorización en Mercado Pago.`,
        );
      } else {
        setFeedbackMsg(
          `Suscripción actualizada al plan ${data.entitlements?.plan?.name || checkoutPlanCode} correctamente.`,
        );
      }
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error procesando suscripción.');
    } finally {
      setSubBusy(false);
    }
  };

  const handleCancelPlanRequest = async (requestId: number) => {
    setCancellingPlanReq(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/admin/subscription/cancel-plan-request', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          requestId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cancelar la solicitud.');
      setPendingPlanRequest(null);
      setFeedbackMsg('Solicitud de cambio de plan cancelada.');
      await loadSubscriptionDetails();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error cancelando solicitud.');
    } finally {
      setCancellingPlanReq(false);
    }
  };

  const handleToggleAutoRenew = async (nextAutoRenew: boolean) => {
    setSubBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/subscription/cancel-auto-renew', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          autoRenew: nextAutoRenew,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar renovación automática.');
      if (data.entitlements) setEntitlements(data.entitlements);
      setFeedbackMsg(
        nextAutoRenew
          ? 'Renovación automática reactivada.'
          : 'Renovación automática pausada al cierre del período actual.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando renovación.');
    } finally {
      setSubBusy(false);
    }
  };

  const totalRevenueCents = orders
    .filter((o) => o.status !== 'Rejected' && o.status !== 'Cancelled')
    .reduce((acc, o) => acc + o.totalCents, 0);

  const features: PlanFeatures | null = entitlements?.plan?.featuresJson || null;
  const limits = entitlements?.plan?.limitsJson || null;
  const usage = entitlements?.usage || null;
  const isBlocked = Boolean(entitlements?.isSubscriptionBlocked);
  const physicalTablesCount = tables.filter((t) => t.code !== 'MOSTRADOR').length;
  const activeQrOrdersCount = orders.filter((o) =>
    ['Received', 'Accepted', 'InPreparation', 'Ready'].includes(o.status),
  ).length;
  const unpaidOrdersCount = orders.filter(
    (o) =>
      o.paymentStatus === 'unpaid' && o.status !== 'Rejected' && o.status !== 'Cancelled',
  ).length;

  const isProductsAtLimit = Boolean(limits && (usage?.productsCount ?? products.length) >= limits.maxProducts);
  const isTablesAtLimit = Boolean(limits && (usage?.tablesCount ?? physicalTablesCount) >= limits.maxTables);
  const isStaffAtLimit = Boolean(
    limits && (usage?.staffUsersCount ?? staff.filter((s) => s.isActive).length) >= limits.maxStaffUsers,
  );

  const renderPlanUpgradeCard = (moduleName: string, minPlan: string, description: string) => (
    <div className="rounded-2xl border border-amber-200/90 bg-white p-8 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4 max-w-xl mx-auto">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 ring-1 ring-amber-600/15">
        {isBlocked ? <AlertTriangle className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
      </div>
      <div>
        <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
          {isBlocked
            ? 'Suscripción pendiente de regularización'
            : `${moduleName} disponible desde Plan ${minPlan}`}
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          {isBlocked ? entitlements?.blockReason : description}
        </p>
        {entitlements && !isBlocked && (
          <p className="mt-1 text-xs text-slate-500">
            Tu plan actual es <strong>{entitlements.plan.name}</strong>. Podés actualizar al instante sin perder datos.
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            setCheckoutPlanCode(minPlan);
            setActiveTab('subscription');
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800"
        >
          <Crown className="h-4 w-4" />
          {isBlocked ? 'Regularizar Suscripción' : `Actualizar a Plan ${minPlan}`}
        </button>
      </div>
    </div>
  );

  const reputationAlertsCount = guestFeedbacks.filter(
    (f) => f.routedTo === 'private_alert' && f.status !== 'resolved',
  ).length;

  const navGroups: Array<{
    title: string;
    items: Array<{
      id: AdminTab;
      label: string;
      icon: typeof UtensilsCrossed;
      locked: boolean;
      badge?: number;
    }>;
  }> = [
    {
      title: 'Operación',
      items: [
        {
          id: 'ai_advisor',
          label: 'Inicio & Resumen',
          icon: LayoutDashboard,
          locked: isBlocked,
        },
        { id: 'menu', label: 'Carta & Precios', icon: UtensilsCrossed, locked: isBlocked },
        { id: 'tables', label: 'Salas & Mesas QR', icon: QrCode, locked: isBlocked },
        {
          id: 'orders_qr',
          label: 'Pedidos QR',
          icon: ShoppingBag,
          locked: isBlocked,
          badge: activeQrOrdersCount > 0 ? activeQrOrdersCount : undefined,
        },
        {
          id: 'reservations_reputation',
          label: 'Reservas & Reseñas',
          icon: CalendarClock,
          locked:
            isBlocked ||
            Boolean(
              features &&
                !features.reservations &&
                !features.publicReservations &&
                !features.guestFeedbackAndMaps,
            ),
          badge: reputationAlertsCount > 0 ? reputationAlertsCount : undefined,
        },
      ],
    },
    {
      title: 'Finanzas & Stock',
      items: [
        {
          id: 'cash',
          label: 'Caja & Facturación',
          icon: Wallet,
          locked: isBlocked || Boolean(features && !features.cashAndBilling),
        },
        {
          id: 'stock',
          label: 'Stock por Unidad',
          icon: Package,
          locked: isBlocked || Boolean(features && !features.inventoryAndRecipes),
        },
        {
          id: 'payments',
          label: 'Medios de Pago',
          icon: CreditCard,
          locked: isBlocked || Boolean(features && !features.digitalPayments),
        },
      ],
    },
    {
      title: 'Crecimiento',
      items: [
        {
          id: 'delivery_crm',
          label: 'Ofertas Flash, Delivery & Promos',
          icon: Truck,
          locked:
            isBlocked ||
            Boolean(
              features &&
                !features.onlineDeliveryStore &&
                !features.promotionsAndCoupons &&
                !features.automatedMessaging &&
                !features.flashOffers,
            ),
        },
      ],
    },
    {
      title: 'Piloto Automático',
      items: [
        {
          id: 'brain',
          label: 'SIBERICA Brain',
          icon: Brain,
          locked: isBlocked || Boolean(features && !features.sibericaBrain),
        },
      ],
    },
    {
      title: 'Cuenta & Sistema',
      items: [
        { id: 'staff', label: 'Equipo & Accesos', icon: Users, locked: isBlocked },
        { id: 'audit', label: 'Auditoría Antifraude', icon: ClipboardList, locked: false },
        { id: 'subscription', label: 'Mi Plan & Cobro', icon: Crown, locked: false },
      ],
    },
  ];

  const activeNavLabel =
    navGroups.flatMap((g) => g.items).find((i) => i.id === activeTab)?.label || 'Panel General';

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col bg-[#061B36] text-white">
      <div className="border-b border-slate-800/80 px-4 py-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <a href="/" title="Portal SIBERICA" className="shrink-0">
              <SibericaLogoMark size={36} />
            </a>
            <div className="min-w-0">
              <p className="font-display text-sm font-extrabold tracking-tight text-white truncate">
                SIBERI<span className="text-sky-400">CA</span> Admin
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                {tenant?.city || 'Panel operativo'}
              </p>
            </div>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={onNavigate}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-2">
          {adminMemberships.length > 1 ? (
            <select
              value={activeMembership.tenantId}
              onChange={(e) => setSelectedTenantId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-bold text-white focus:border-sky-500 focus:outline-none"
            >
              {adminMemberships.map((m) => (
                <option key={m.id} value={m.tenantId}>
                  {m.tenantName}
                </option>
              ))}
            </select>
          ) : (
            <p className="truncate text-xs font-bold text-white">
              {tenant?.name || activeMembership.tenantName}
            </p>
          )}
          {entitlements && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">Plan actual</span>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('subscription');
                  onNavigate?.();
                }}
                className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-300 ring-1 ring-sky-500/30 hover:bg-sky-500/25"
              >
                {entitlements.plan.name}
              </button>
            </div>
          )}
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <p className="px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
              {group.title}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      onNavigate?.();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-blue-600 text-white shadow-xs'
                        : item.locked
                          ? 'text-slate-500 hover:bg-slate-800/60 hover:text-slate-300'
                          : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive
                            ? 'text-white'
                            : item.locked
                              ? 'text-slate-600'
                              : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {item.badge !== undefined && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                      {item.locked && <Lock className="h-3 w-3 text-amber-400" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-800/80 p-3 space-y-2">
        <div className="px-2 space-y-0.5">
          <p className="truncate text-[11px] font-medium text-slate-400">{authUser.email}</p>
          <p className="truncate font-mono text-[10px] text-slate-500">
            Versión v{tenant?.appVersion || entitlements?.appVersion || entitlements?.systemVersion || '1.0.0'}
          </p>
        </div>
        {(() => {
          const planKey = String(entitlements?.plan?.code || tenant?.plan || 'Starter')
            .trim()
            .toLowerCase();
          const manualMeta =
            planKey === 'enterprise'
              ? {
                  href: '/Manual_Usuario_SIBERICA_Enterprise.html',
                  label: 'Manual Plan Enterprise',
                }
              : planKey === 'pro'
                ? {
                    href: '/Manual_Usuario_SIBERICA_Pro.html',
                    label: 'Manual Plan Pro',
                  }
                : {
                    href: '/Manual_Usuario_SIBERICA_Starter.html',
                    label: 'Manual Plan Starter Free',
                  };
          return (
            <a
              href={manualMeta.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
              title={`Abrir ${manualMeta.label} en una nueva pestaña`}
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{manualMeta.label}</span>
            </a>
          );
        })()}
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
        >
          <LogOut className="h-3.5 w-3.5 text-slate-400" />
          Salir
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex">
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen border-r border-slate-800/80">
        {renderSidebarContent()}
      </aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#061B36]/70 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl">
            {renderSidebarContent(() => setMobileNavOpen(false))}
          </div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 border-b border-[#DCE5F0] bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCE5F0] bg-white text-[#061B36] hover:bg-slate-50 lg:hidden"
                aria-label="Abrir menú"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="truncate font-display text-base font-extrabold tracking-tight text-[#061B36] sm:text-lg">
                    {activeNavLabel}
                  </h1>
                  {entitlements && (
                    <span className="hidden sm:inline-flex items-center rounded-md border border-[#DCE5F0] bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-bold text-slate-700">
                      {entitlements.plan.name}
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-slate-500">
                  {tenant?.name || activeMembership.tenantName}
                  {tenant?.city ? ` · ${tenant.city}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isBlocked && (!features || features.waiterApp) ? (
                <a
                  href={`/waiter?tenantId=${activeMembership.tenantId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-semibold text-[#061B36] hover:bg-slate-50"
                >
                  App Mozos
                  <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCheckoutPlanCode('Pro');
                    setActiveTab('subscription');
                  }}
                  title="App Mozos disponible desde Plan Pro"
                  className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Mozos (Pro)
                </button>
              )}

              {!isBlocked && (!features || features.kitchenKds) ? (
                <a
                  href={`/kitchen?tenantId=${activeMembership.tenantId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-semibold text-[#061B36] hover:bg-slate-50"
                >
                  Cocina
                  <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCheckoutPlanCode('Pro');
                    setActiveTab('subscription');
                  }}
                  title="Monitor de Cocina disponible desde Plan Pro"
                  className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Cocina (Pro)
                </button>
              )}

              {!isBlocked && features?.executivePulse ? (
                <a
                  href={`/pulso?tenantId=${activeMembership.tenantId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DCE5F0] bg-[#061B36] px-3 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Smartphone className="h-3.5 w-3.5 text-sky-300" />
                  Pulso Móvil
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCheckoutPlanCode('Enterprise');
                    setActiveTab('subscription');
                  }}
                  title="Pulso Móvil (/pulso) y Resumen Nocturno WhatsApp en Caja exclusivos de Plan Enterprise"
                  className="hidden sm:inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Pulso (Enterprise)
                </button>
              )}

              {onSwitchSession && features?.staffPinAntifraud && (
                <QuickPinSwitchButton
                  authToken={authToken}
                  tenantId={activeMembership.tenantId}
                  currentEmail={authUser.email}
                  currentRoleLabel={ROLE_LABELS[activeMembership.role] || activeMembership.role}
                  onGoToAssignPin={() => setActiveTab('staff')}
                  onSwitchSession={onSwitchSession}
                />
              )}

              <button
                type="button"
                onClick={() => setChangePwdOpen(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DCE5F0] bg-white px-2.5 sm:px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                title="Cambiar clave"
              >
                <KeyRound className="h-3.5 w-3.5 text-blue-700" />
                <span className="hidden md:inline">Clave</span>
              </button>

              <PWAInstallButton compact />

              <button
                type="button"
                onClick={() => void loadWorkspace()}
                className="inline-flex min-h-[36px] items-center justify-center rounded-xl border border-[#DCE5F0] bg-white px-2.5 text-slate-700 hover:bg-slate-50"
                title="Actualizar"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-2.5 sm:px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Salir</span>
              </button>
            </div>
          </div>
        </header>

        <DemoSandboxBanner
          tenantId={activeMembership.tenantId}
          tenantSlug={tenant?.slug}
          activeApp="admin"
          demoQrToken={tables.find((t) => t.code !== 'MOSTRADOR')?.qrToken}
        />

        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 sm:p-6 lg:p-8 space-y-6">
        <SystemVersionBanner
          appVersion={tenant?.appVersion || entitlements?.appVersion}
          systemVersion={entitlements?.systemVersion}
          systemVersionNotes={entitlements?.systemVersionNotes}
          authToken={authToken}
          tenantId={activeMembership.tenantId}
          onUpdated={(nextVer) => {
            setTenant((prev) => (prev ? { ...prev, appVersion: nextVer } : prev));
            setEntitlements((prev) => (prev ? { ...prev, appVersion: nextVer } : prev));
          }}
        />
        {/* SUBSCRIPTION STATUS BANNER (TRIAL / PAST DUE) */}
        {entitlements?.isSubscriptionBlocked && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
              <span>
                <strong>Suscripción pausada:</strong> {entitlements.blockReason}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('subscription')}
              className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800"
            >
              Activar / Pagar Plan
            </button>
          </div>
        )}

        {entitlements &&
          !entitlements.isSubscriptionBlocked &&
          entitlements.subscriptionStatus === 'trialing' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs text-blue-950">
              <div className="flex items-center gap-2.5">
                <Crown className="h-4 w-4 shrink-0 text-blue-700" />
                <span>
                  Estás en período de prueba gratuita del plan{' '}
                  <strong>{entitlements.plan.name}</strong> · Quedan{' '}
                  <strong className="font-mono">{entitlements.daysLeftInTrial ?? 0} días</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('subscription')}
                className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800"
              >
                Configurar cobro o cambiar plan
              </button>
            </div>
          )}

        {/* GUIDED ONBOARDING CHECKLIST */}
        {entitlements && !entitlements.onboardingCompleted && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  Primeros pasos para dejar {tenant?.name} listo para atender
                </h2>
                <p className="text-xs text-slate-500">
                  Completá estos 3 pasos iniciales para comenzar a operar con códigos QR en mesa.
                </p>
              </div>
              <button
                type="button"
                disabled={onboardingDismissBusy}
                onClick={() => void handleOnboardingProgress(3, true)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Finalizar guía
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${
                      entitlements.onboardingChecks.hasMenuItems
                        ? 'text-emerald-600'
                        : 'text-slate-300'
                    }`}
                  />
                  <span className="font-semibold text-slate-800">
                    1. Cargá tu primer plato en la Carta
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('menu')}
                  className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  Ir a Carta
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${
                      entitlements.onboardingChecks.hasQrTables
                        ? 'text-emerald-600'
                        : 'text-slate-300'
                    }`}
                  />
                  <span className="font-semibold text-slate-800">
                    2. Revisá o creá mesas con QR
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('tables')}
                  className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  Mesas QR
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${
                      entitlements.onboardingChecks.hasTestedQrOrder
                        ? 'text-emerald-600'
                        : 'text-slate-300'
                    }`}
                  />
                  <span className="font-semibold text-slate-800">
                    3. Probá tu primer pedido QR
                  </span>
                </div>
                {tables.find((t) => t.code !== 'MOSTRADOR') ? (
                  <a
                    href={`/qr/${encodeURIComponent(tables.find((t) => t.code !== 'MOSTRADOR')!.qrToken)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-800"
                  >
                    Abrir QR
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveTab('orders_qr')}
                    className="shrink-0 rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Pedidos QR
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Platos en Carta</p>
            <p className="mt-1 font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
              {products.length}
              {limits && (
                <span className="ml-1 text-xs font-semibold text-slate-400">
                  / {limits.maxProducts}
                </span>
              )}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Mesas con QR</p>
            <p className="mt-1 font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
              {physicalTablesCount}
              {limits && (
                <span className="ml-1 text-xs font-semibold text-slate-400">
                  / {limits.maxTables}
                </span>
              )}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pedidos sin Cobrar</p>
            <p className="mt-1 font-mono text-2xl font-extrabold text-amber-700 tabular-nums">
              {features && !features.cashAndBilling ? unpaidOrdersCount : unpaidOrders.length}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Facturación Acumulada</p>
            <p className="mt-1 font-mono text-2xl font-extrabold text-blue-800 tabular-nums">
              {formatARS(totalRevenueCents)}
            </p>
          </div>
        </section>

        {errorMsg && <InlineErrorAlert message={errorMsg} onClear={() => setErrorMsg(null)} />}
        {feedbackMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            {feedbackMsg}
          </div>
        )}

        {/* TAB 1: MENU */}
        {activeTab === 'menu' && (
          <AdminMenuTab
            categories={categories}
            products={products}
            features={features}
            limits={limits}
            planName={entitlements?.plan.name || 'Starter Free'}
            isBlocked={isBlocked}
            isProductsAtLimit={isProductsAtLimit}
            exportingData={exportingData}
            catName={catName}
            editingCatId={editingCatId}
            editingCatName={editingCatName}
            confirmDeleteCatId={confirmDeleteCatId}
            prodCategoryId={prodCategoryId}
            prodStation={prodStation}
            prodName={prodName}
            prodPricePesos={prodPricePesos}
            prodDesc={prodDesc}
            prodIngredients={prodIngredients}
            prodAllergens={prodAllergens}
            prodImageUrl={prodImageUrl}
            prodPrepMinutes={prodPrepMinutes}
            prodIsCombo={prodIsCombo}
            prodComboDraft={prodComboDraft}
            prodVariantsDraft={prodVariantsDraft}
            prodModifiersDraft={prodModifiersDraft}
            confirmDeleteProdId={confirmDeleteProdId}
            onUpgradeToPro={() => {
              setCheckoutPlanCode('Pro');
              setActiveTab('subscription');
            }}
            onGoToSubscription={() => setActiveTab('subscription')}
            onOpenImportModal={() => setImportModalOpen(true)}
            onExportPortableData={() => void handleExportPortableData()}
            onSetCatName={setCatName}
            onCreateCategory={(e) => void handleCreateCategory(e)}
            onSetEditingCatId={setEditingCatId}
            onSetEditingCatName={setEditingCatName}
            onUpdateCategory={(id) => void handleUpdateCategory(id)}
            onSetConfirmDeleteCatId={setConfirmDeleteCatId}
            onDeleteCategory={(id) => void handleDeleteCategory(id)}
            onSetProdCategoryId={setProdCategoryId}
            onSetProdStation={setProdStation}
            onSetProdName={setProdName}
            onSetProdPricePesos={setProdPricePesos}
            onSetProdDesc={setProdDesc}
            onSetProdIngredients={setProdIngredients}
            onSetProdAllergens={setProdAllergens}
            onSetProdImageUrl={setProdImageUrl}
            onSetProdPrepMinutes={setProdPrepMinutes}
            onSetProdIsCombo={setProdIsCombo}
            onSetProdComboDraft={setProdComboDraft}
            onSetProdVariantsDraft={setProdVariantsDraft}
            onSetProdModifiersDraft={setProdModifiersDraft}
            onCreateProduct={(e) => void handleCreateProduct(e)}
            onOpenEditProductModal={openEditProductModal}
            onToggleProductAiPromote={(id, next) => void handleToggleProductAiPromote(id, next)}
            onToggleProduct={(id, next) => void handleToggleProduct(id, next)}
            onSetConfirmDeleteProdId={setConfirmDeleteProdId}
            onDeleteProduct={(id) => void handleDeleteProduct(id)}
          />
        )}

        {/* TAB 1B: STOCK POR UNIDAD */}
        {activeTab === 'stock' &&
          (isBlocked || (features && !features.inventoryAndRecipes) ? (
            renderPlanUpgradeCard(
              'Control de Stock por Unidad',
              'Pro',
              'Llevá el conteo en unidades (bebidas, botellas, postres, hamburguesas) con alerta de mínimo, descuento automático al vender y pausa en carta al llegar a 0.',
            )
          ) : (
            <AdminStockMenuEngTab
              tenantId={activeMembership.tenantId}
              authToken={authToken}
              onRefresh={loadWorkspace}
              onFeedback={(msg) => setFeedbackMsg(msg || null)}
              onError={(msg) => setErrorMsg(msg || null)}
            />
          ))}

        {/* TAB 2: TABLES, BRANCHES & THERMAL PRINTERS */}
        {activeTab === 'tables' && (
          <AdminTablesTab
            branches={branches}
            activeBranch={activeBranch}
            selectedBranchId={selectedBranchId}
            diningRooms={diningRooms}
            tables={tables}
            features={features}
            limits={limits}
            usage={usage}
            planName={entitlements?.plan.name || 'Starter Free'}
            isBlocked={isBlocked}
            isTablesAtLimit={isTablesAtLimit}
            newBranchName={newBranchName}
            newBranchAddress={newBranchAddress}
            branchAddressInput={branchAddressInput}
            branchLatInput={branchLatInput}
            branchLngInput={branchLngInput}
            branchCuisineTag={branchCuisineTag}
            branchDiscoveryBio={branchDiscoveryBio}
            branchCoverImageUrl={branchCoverImageUrl}
            branchFlashEnabled={branchFlashEnabled}
            branchFlashOfferLabel={branchFlashOfferLabel}
            branchFlashThreshold={branchFlashThreshold}
            branchFlashDurationHours={branchFlashDurationHours}
            savingDiscoveryBranch={savingDiscoveryBranch}
            geocodingBranch={geocodingBranch}
            roomName={roomName}
            editingRoomId={editingRoomId}
            editingRoomName={editingRoomName}
            confirmDeleteRoomId={confirmDeleteRoomId}
            tableRoomId={tableRoomId}
            tableCode={tableCode}
            tableSeats={tableSeats}
            editingTableId={editingTableId}
            editTableCode={editTableCode}
            editTableSeats={editTableSeats}
            editTableRoomId={editTableRoomId}
            confirmDeleteTableId={confirmDeleteTableId}
            printerCfg={printerCfg}
            savingPrinters={savingPrinters}
            onSelectBranchId={setSelectedBranchId}
            onSetNewBranchName={setNewBranchName}
            onSetNewBranchAddress={setNewBranchAddress}
            onCreateBranch={(e) => void handleCreateBranch(e)}
            onToggleBranchOpenNow={(id, next) => void handleToggleBranchOpenNow(id, next)}
            onSetBranchAddressInput={setBranchAddressInput}
            onGeocodeBranchAddress={() => void handleGeocodeBranchAddress()}
            onSetBranchLatInput={setBranchLatInput}
            onSetBranchLngInput={setBranchLngInput}
            onUseCurrentGpsForBranch={handleUseCurrentGpsForBranch}
            onSetBranchCuisineTag={setBranchCuisineTag}
            onSetBranchDiscoveryBio={setBranchDiscoveryBio}
            onSetBranchCoverImageUrl={setBranchCoverImageUrl}
            onSetBranchFlashEnabled={setBranchFlashEnabled}
            onSetBranchFlashOfferLabel={setBranchFlashOfferLabel}
            onSetBranchFlashThreshold={setBranchFlashThreshold}
            onSetBranchFlashDurationHours={setBranchFlashDurationHours}
            onSaveBranchDiscovery={(e) => void handleSaveBranchDiscovery(e)}
            onSetRoomName={setRoomName}
            onCreateRoom={(e) => void handleCreateRoom(e)}
            onSetEditingRoomId={setEditingRoomId}
            onSetEditingRoomName={setEditingRoomName}
            onUpdateRoom={(id) => void handleUpdateRoom(id)}
            onSetConfirmDeleteRoomId={setConfirmDeleteRoomId}
            onDeleteRoom={(id) => void handleDeleteRoom(id)}
            onSetTableRoomId={setTableRoomId}
            onSetTableCode={setTableCode}
            onSetTableSeats={setTableSeats}
            onCreateTable={(e) => void handleCreateTable(e)}
            onSetPrinterCfg={setPrinterCfg}
            onSavePrinters={(e) => void handleSavePrinters(e)}
            onTestPrinter={(station) => void handleTestPrinter(station)}
            onSetEditingTableId={setEditingTableId}
            onSetEditTableCode={setEditTableCode}
            onSetEditTableSeats={setEditTableSeats}
            onSetEditTableRoomId={setEditTableRoomId}
            onUpdateTable={(id) => void handleUpdateTable(id)}
            onSetConfirmDeleteTableId={setConfirmDeleteTableId}
            onDeleteTable={(id) => void handleDeleteTable(id)}
            onFeedback={(msg) => setFeedbackMsg(msg)}
            onUpgradePlan={(planCode) => {
              setCheckoutPlanCode(planCode);
              setActiveTab('subscription');
            }}
            onGoToSubscription={() => setActiveTab('subscription')}
          />
        )}

        {/* TAB 2A: PEDIDOS QR BÁSICOS (DISPONIBLE EN TODOS LOS PLANES, CLAVE PARA STARTER) */}
        {activeTab === 'orders_qr' && (
          <AdminQrOrdersTab
            orders={orders}
            filter={ordersQrFilter}
            onFilterChange={setOrdersQrFilter}
            activeQrOrdersCount={activeQrOrdersCount}
            busyBasicOrderId={busyBasicOrderId}
            isBlocked={isBlocked}
            onUpdateStatus={(orderId, status) => void handleBasicOrderStatus(orderId, status)}
            onMarkPaid={(orderId, paymentStatus) =>
              void handleMarkOrderPaidBasic(orderId, paymentStatus)
            }
          />
        )}

        {/* TAB 2B: RESERVAS ONLINE, ENCUESTA 1-TOQUE & RESEÑAS GOOGLE MAPS */}
        {activeTab === 'reservations_reputation' &&
          (isBlocked ||
          (features &&
            !features.reservations &&
            !features.publicReservations &&
            !features.guestFeedbackAndMaps) ? (
            renderPlanUpgradeCard(
              'Reservas & Reseñas Google Maps',
              'Pro',
              'Agendá reservas en salón y online (/reservar), bloqueá mesas automáticamente y capturá reseñas de 4–5★ en Google Maps con alertas privadas ante 1–3★.',
            )
          ) : (
            <AdminReservationsReputationTab
              tenantId={activeMembership.tenantId}
              tenant={tenant}
              authToken={authToken}
              tables={tables}
              reservations={reservations}
              guestFeedbacks={guestFeedbacks}
              reservationsEnabled={Boolean(features?.reservations ?? true)}
              publicBookingEnabled={Boolean(features?.publicReservations ?? true)}
              guestFeedbackEnabled={Boolean(features?.guestFeedbackAndMaps ?? true)}
              resTableId={resTableId}
              resCustomerName={resCustomerName}
              resCustomerPhone={resCustomerPhone}
              resPartySize={resPartySize}
              resReservedFor={resReservedFor}
              resNotes={resNotes}
              onSetResTableId={setResTableId}
              onSetResCustomerName={setResCustomerName}
              onSetResCustomerPhone={setResCustomerPhone}
              onSetResPartySize={setResPartySize}
              onSetResReservedFor={setResReservedFor}
              onSetResNotes={setResNotes}
              onCreateReservation={(e) => void handleCreateReservation(e)}
              onUpdateReservationStatus={(id, status) =>
                void handleUpdateReservationStatus(id, status)
              }
              onRefresh={loadWorkspace}
              onUpdatedTenant={(updated) => setTenant(updated)}
              onUpgradePlan={() => {
                setCheckoutPlanCode('Pro');
                setActiveTab('subscription');
              }}
              onFeedback={(msg) => setFeedbackMsg(msg || null)}
              onError={(msg) => setErrorMsg(msg || null)}
            />
          ))}

        {/* TAB 3: CAJA, MOVIMIENTOS, CIERRE X/Z & FACTURACIÓN ELECTRÓNICA */}
        {activeTab === 'cash' &&
          (isBlocked || (features && !features.cashAndBilling) ? (
            renderPlanUpgradeCard(
              'Caja Registradora & Facturación',
              'Pro',
              'Abrí cajas por turno o sucursal, emití Factura A/B/C (con certificados ARCA) y Ticket X, cobrá dividido, generá Cierres X/Z y exportá Libro IVA Ventas.',
            )
          ) : (
          <AdminCashBillingTab
            tenantId={activeMembership.tenantId}
            tenantName={tenant?.name || activeMembership.tenantName}
            actorEmail={authUser.email}
            authToken={authToken}
            branches={branches}
            fiscalConfig={fiscalConfig}
            openRegister={openRegister}
            openRegisters={openRegisters}
            selectedRegisterId={selectedRegisterId}
            onSelectRegister={(regId) => {
              setSelectedRegisterId(regId);
              void loadCashier(regId, true);
            }}
            printerConfig={printerCfg}
            closedRegisters={closedRegisters}
            movements={effectiveCashMovements}
            invoices={effectiveInvoices}
            fiscalClosures={fiscalClosures}
            unpaidOrders={effectiveUnpaidOrders}
            summary={cashSummary}
            automatedMessagingEnabled={Boolean(features?.automatedMessaging)}
            executivePulseEnabled={Boolean(features?.executivePulse)}
            onUpgradeEnterprise={() => {
              setCheckoutPlanCode('Enterprise');
              setActiveTab('subscription');
            }}
            onOfflineMovementRecorded={handleOfflineMovementRecorded}
            onOfflineInvoiceIssued={handleOfflineInvoiceIssued}
            onRefresh={loadWorkspace}
            onFeedback={(msg) => setFeedbackMsg(msg)}
            onError={(msg) => setErrorMsg(msg)}
          />
          ))}

        {/* TAB 3B: MEDIOS DE PAGO (MERCADO PAGO & ALIAS DE TRANSFERENCIA) */}
        {activeTab === 'payments' &&
          (isBlocked || (features && !features.digitalPayments) ? (
            renderPlanUpgradeCard(
              'Medios de Pago Digitales en Mesa',
              'Pro',
              'Mostrá tu link de Mercado Pago y Alias/CBU al comensal directamente en la carta QR al momento de pedir la cuenta.',
            )
          ) : (
          <AdminPaymentSettingsTab
            tenantId={activeMembership.tenantId}
            tenant={tenant}
            authToken={authToken}
            qrSelfCheckoutEnabled={Boolean(features?.qrSelfCheckout)}
            qrPaymentIntents={qrPaymentIntents}
            onRefresh={loadWorkspace}
            onUpdated={(updated) => setTenant(updated)}
            onFeedback={(msg) => setFeedbackMsg(msg || null)}
            onError={(msg) => setErrorMsg(msg || null)}
          />
          ))}

        {/* TAB 1: INICIO & RESUMEN EN TIEMPO REAL + CONSULTOR IA */}
        {activeTab === 'ai_advisor' &&
          (isBlocked ? (
            renderPlanUpgradeCard(
              'Inicio & Resumen en Tiempo Real',
              'Starter',
              'Regularizá tu suscripción para acceder a las métricas y resumen operativo en vivo del local.',
            )
          ) : (
            <AdminAiAdvisorTab
              tenantId={activeMembership.tenantId}
              authToken={authToken}
              aiAssistantEnabled={Boolean(features?.aiAssistant ?? true)}
              onUpgradePlan={() => {
                setCheckoutPlanCode('Pro');
                setActiveTab('subscription');
              }}
              onError={(msg) => setErrorMsg(msg || null)}
            />
          ))}

        {/* TAB: SIBERICA BRAIN (PILOTO AUTOMÁTICO ENTERPRISE) */}
        {activeTab === 'brain' &&
          (isBlocked ? (
            renderPlanUpgradeCard(
              'SIBERICA Brain',
              'Enterprise',
              'Regularizá tu suscripción para operar SIBERICA Brain y sus reglas autónomas de salón, KDS, márgenes y Ofertas Flash anti-merma.',
            )
          ) : (
            <AdminBrainTab
              tenantId={activeMembership.tenantId}
              authToken={authToken}
              enterpriseEnabled={Boolean(features?.sibericaBrain)}
              refreshSignal={brainRefreshSignal}
              onUpgradeEnterprise={() => {
                setCheckoutPlanCode('Enterprise');
                setActiveTab('subscription');
              }}
              onWorkspaceSynced={loadWorkspace}
              onFeedback={(msg) => setFeedbackMsg(msg || null)}
              onError={(msg) => setErrorMsg(msg || null)}
            />
          ))}

        {/* TAB 3D: OFERTAS FLASH, DELIVERY PROPIO, PROMOCIONES, HAPPY HOUR & EMAILS */}
        {activeTab === 'delivery_crm' &&
          (isBlocked ||
          (features &&
            !features.onlineDeliveryStore &&
            !features.promotionsAndCoupons &&
            !features.automatedMessaging &&
            !features.flashOffers) ? (
            renderPlanUpgradeCard(
              'Ofertas Flash, Tienda Online & Promociones',
              'Pro',
              'Lanzá Ofertas Flash con cuenta regresiva y cupo límite en SIBERICA Go, activá tu tienda online sin comisiones (/pedir/tu-local), promociones automáticas y mensajería transaccional.',
            )
          ) : tenant && features ? (
            <AdminDeliveryCrmTab
              tenant={tenant}
              authToken={authToken}
              planFeatures={features}
              onRefreshWorkspace={loadWorkspace}
              onUpgradeToPro={() => setActiveTab('subscription')}
              onFeedback={(msg) => setFeedbackMsg(msg || null)}
              onError={(msg) => setErrorMsg(msg || null)}
            />
          ) : null)}

        {/* TAB 4: STAFF & CREDENTIALS */}
        {activeTab === 'staff' && (
          <AdminStaffTab
            authUserEmail={authUser.email}
            staff={staff}
            features={features}
            limits={limits}
            usage={usage}
            planName={entitlements?.plan.name || 'Starter Free'}
            isStaffAtLimit={isStaffAtLimit}
            isBlocked={isBlocked}
            staffDisplayName={staffDisplayName}
            staffEmail={staffEmail}
            staffPassword={staffPassword}
            staffRole={staffRole}
            staffPin={staffPin}
            generatedResetInfo={generatedResetInfo}
            confirmDeleteStaffId={confirmDeleteStaffId}
            onSetStaffDisplayName={setStaffDisplayName}
            onSetStaffEmail={setStaffEmail}
            onSetStaffPassword={setStaffPassword}
            onSetStaffRole={setStaffRole}
            onSetStaffPin={setStaffPin}
            onSaveStaffCredentials={(e) => void handleSaveStaffCredentials(e)}
            onUpgradeToPro={() => {
              setCheckoutPlanCode('Pro');
              setActiveTab('subscription');
            }}
            onGoToSubscription={() => setActiveTab('subscription')}
            onCopyResetCode={(code) => {
              void navigator.clipboard?.writeText(code);
              setFeedbackMsg(`Código ${code} copiado.`);
            }}
            onDismissResetInfo={() => setGeneratedResetInfo(null)}
            onOpenPinModal={(member) => {
              setEditingPinStaff(member);
              setStaffPinDraft('');
            }}
            onOpenPermsModal={(member, resolved) => {
              setEditingPermsStaff(member);
              setStaffPermsDraft(resolved);
            }}
            onGenerateResetCode={(membershipId) => void handleGenerateResetCode(membershipId)}
            onToggleStaffStatus={(member) => void handleToggleStaffStatus(member)}
            onSetConfirmDeleteStaffId={setConfirmDeleteStaffId}
            onDeleteStaff={(membershipId) => void handleDeleteStaff(membershipId)}
          />
        )}

        {/* TAB 5: AUDITORÍA ANTIFRAUDE */}
        {activeTab === 'audit' && (
          <AdminAuditLogsTab
            tenantLabel={tenant?.name || activeMembership.tenantName}
            auditLogs={auditLogs}
          />
        )}

        {/* TAB 6: MI PLAN, CUOTAS DE USO, CHECKOUT & FACTURACIÓN SAAS */}
        {activeTab === 'subscription' && (
          <AdminSubscriptionTab
            tenant={tenant}
            entitlements={entitlements}
            availablePlans={availablePlans}
            planChangeRequests={planChangeRequests}
            pendingPlanRequest={pendingPlanRequest}
            subInvoices={subInvoices}
            subBusy={subBusy}
            cancellingPlanReq={cancellingPlanReq}
            checkoutPlanCode={checkoutPlanCode}
            checkoutCycle={checkoutCycle}
            checkoutGateway={checkoutGateway}
            checkoutCardLast4={checkoutCardLast4}
            checkoutEmail={checkoutEmail}
            planRequestNotes={planRequestNotes}
            subCheckoutUrl={subCheckoutUrl}
            onSetCheckoutPlanCode={setCheckoutPlanCode}
            onSetCheckoutCycle={setCheckoutCycle}
            onSetCheckoutGateway={setCheckoutGateway}
            onSetCheckoutCardLast4={setCheckoutCardLast4}
            onSetCheckoutEmail={setCheckoutEmail}
            onSetPlanRequestNotes={setPlanRequestNotes}
            onToggleAutoRenew={(next) => void handleToggleAutoRenew(next)}
            onCancelPlanRequest={(id) => void handleCancelPlanRequest(id)}
            onCheckoutSubscription={(e) => void handleCheckoutSubscription(e)}
          />
        )}
        </main>
      </div>

      <ChangePasswordModal
        isOpen={changePwdOpen}
        onClose={() => setChangePwdOpen(false)}
        authToken={authToken}
        userEmail={authUser.email}
        endpoint="/api/auth/change-password"
        onTokenRotated={(newToken) => onSwitchSession?.(newToken, authUser, memberships)}
      />

      <AdminDishEditModal
        editingProduct={editingProduct}
        categories={categories}
        products={products}
        features={features}
        editProdCategoryId={editProdCategoryId}
        editProdStation={editProdStation}
        editProdName={editProdName}
        editProdPricePesos={editProdPricePesos}
        editProdCostPesos={editProdCostPesos}
        editProdDesc={editProdDesc}
        editProdIngredients={editProdIngredients}
        editProdAllergens={editProdAllergens}
        editProdImageUrl={editProdImageUrl}
        editProdPrepMinutes={editProdPrepMinutes}
        editProdIsCombo={editProdIsCombo}
        editProdComboDraft={editProdComboDraft}
        editProdVariantsDraft={editProdVariantsDraft}
        editProdModifiersDraft={editProdModifiersDraft}
        onSetCategoryId={setEditProdCategoryId}
        onSetStation={setEditProdStation}
        onSetName={setEditProdName}
        onSetPricePesos={setEditProdPricePesos}
        onSetCostPesos={setEditProdCostPesos}
        onSetDesc={setEditProdDesc}
        onSetIngredients={setEditProdIngredients}
        onSetAllergens={setEditProdAllergens}
        onSetImageUrl={setEditProdImageUrl}
        onSetPrepMinutes={setEditProdPrepMinutes}
        onSetIsCombo={setEditProdIsCombo}
        onSetComboDraft={setEditProdComboDraft}
        onSetVariantsDraft={setEditProdVariantsDraft}
        onSetModifiersDraft={setEditProdModifiersDraft}
        onClose={() => setEditingProduct(null)}
        onSubmit={(e) => void handleSaveEditedProduct(e)}
      />

      <AdminAiMenuImporterModal
        open={importModalOpen}
        importKind={importKind}
        importFileName={importFileName}
        importBase64={importBase64}
        importText={importText}
        importingAi={importingAi}
        committingImport={committingImport}
        importDraft={importDraft}
        onClose={() => setImportModalOpen(false)}
        onSetImportKind={setImportKind}
        onSetImportText={setImportText}
        onSetImportDraft={setImportDraft}
        onSelectFile={handleSelectImportFile}
        onRunAiImport={(e) => void handleRunAiMenuImport(e)}
        onCommitImport={() => void handleCommitImportedMenu()}
      />

      <AdminStaffSecurityModals
        editingPinStaff={editingPinStaff}
        staffPinDraft={staffPinDraft}
        savingPinStaff={savingPinStaff}
        onSetStaffPinDraft={setStaffPinDraft}
        onClosePinModal={() => setEditingPinStaff(null)}
        onSubmitPinModal={(e) => void handleSaveStaffPin(e)}
        editingPermsStaff={editingPermsStaff}
        staffPermsDraft={staffPermsDraft}
        savingPermsStaff={savingPermsStaff}
        onSetStaffPermsDraft={setStaffPermsDraft}
        onClosePermsModal={() => {
          setEditingPermsStaff(null);
          setStaffPermsDraft(null);
        }}
        onSubmitPermsModal={(e) => void handleSaveStaffPermissions(e)}
      />
    </div>
  );
}
