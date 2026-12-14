import {
  BellRing,
  Bookmark,
  Bot,
  Calculator,
  CalendarX2,
  Camera,
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  ExternalLink,
  Heart,
  LogOut,
  Minus,
  Plus,
  QrCode,
  Receipt,
  Send,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  User,
  UtensilsCrossed,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useDinerSession } from '../hooks/useDinerSession.ts';
import { useWebSocketRoom } from '../hooks/useWebSocketRoom.ts';
import { SibericaLogo, SibericaLogoMark } from './SibericaLogo.tsx';
import {
  formatCachedTime,
  qrSessionCacheKey,
  readOfflineCache,
  saveOfflineCache,
} from '../lib/offlineCache.ts';
import {
  ORDER_STATUS_META,
  formatARS,
  type Branch,
  type Category,
  type ChatMessageRecord,
  type DiningRoom,
  type FlashOfferRecord,
  type GuestFeedbackRecord,
  type Order,
  type PlanFeatures,
  type Product,
  type PromotionRecord,
  type ProposedCartItem,
  type QRSession,
  type QrPaymentIntentRecord,
  type RagRetrievalMeta,
  type RestaurantTable,
  type TableRequestRecord,
  type TableRequestType,
  type Tenant,
} from '../types.ts';
import {
  computeClientFlashUnitPricing,
  evaluateClientCartFlashOffers,
  formatClientFlashBadge,
  formatFlashCountdown,
  getBestProductFlashOffer,
  getClientRemainingFlashUnits,
  isClientFlashOfferLive,
} from '../utils/flashOffersClient.ts';
import {
  getActiveAutoPromotions,
  getClientArgentinaTimeParts,
  previewPromotionDiscount,
} from '../utils/promotionsClient.ts';
import { InlineErrorAlert, useErrorReporter } from './ErrorReporterProvider.tsx';
import { CustomerCheckoutSection } from './customer/CustomerCheckoutSection.tsx';
import { CustomerFeedbackSurvey } from './customer/CustomerFeedbackSurvey.tsx';
import { CustomerSplitBillSection } from './customer/CustomerSplitBillSection.tsx';
import { DinerAuthModal } from './diner/DinerAuthModal.tsx';
import { DinerQrScannerModal } from './diner/DinerQrScannerModal.tsx';

interface CartLine {
  key: string;
  product: Product;
  variantId?: string;
  variantName?: string;
  modifierOptionIds: string[];
  modifiersSummary: string[];
  comboOptionIds?: string[];
  comboSummary?: string[];
  unitPriceCents: number;
  quantity: number;
  notes: string;
}

interface CustomerAppProps {
  initialQrToken: string;
}

type MobileSection = 'menu' | 'ai' | 'orders';

function ProductThumbnail({ imageUrl, name }: { imageUrl: string; name: string }) {
  const [failed, setFailed] = useState(false);

  if (!imageUrl || failed) {
    return (
      <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-lg font-bold text-blue-800 sm:h-24 sm:w-24">
        {name.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={imageUrl}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-20 w-20 shrink-0 rounded-xl border border-slate-200 object-cover sm:h-24 sm:w-24"
    />
  );
}

export function CustomerApp({ initialQrToken }: CustomerAppProps) {
  const [activeToken, setActiveToken] = useState(initialQrToken);
  const [manualTokenInput, setManualTokenInput] = useState(initialQrToken);

  const [session, setSession] = useState<QRSession | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [planMeta, setPlanMeta] = useState<{
    code: string;
    name: string;
    monthlyPriceCents?: number;
    showSibericaBadge?: boolean;
    features: PlanFeatures;
  } | null>(null);
  const [branch, setBranch] = useState<Branch | null>(null);
  const [room, setRoom] = useState<DiningRoom | null>(null);
  const [table, setTable] = useState<RestaurantTable | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [promotions, setPromotions] = useState<PromotionRecord[]>([]);
  const [flashOffers, setFlashOffers] = useState<FlashOfferRecord[]>([]);
  const [flashNowMs, setFlashNowMs] = useState(() => Date.now());
  const [tableRequests, setTableRequests] = useState<TableRequestRecord[]>([]);
  const [loading, setLoading] = useState(Boolean(initialQrToken));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isOfflineReadOnly, setIsOfflineReadOnly] = useState(false);
  const [reservedMessage, setReservedMessage] = useState<string | null>(null);
  const [requestBusy, setRequestBusy] = useState<TableRequestType | null>(null);
  const [requestNotice, setRequestNotice] = useState<string | null>(null);

  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSection, setMobileSection] = useState<MobileSection>('menu');

  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(undefined);
  const [selectedModIds, setSelectedModIds] = useState<string[]>([]);
  const [selectedComboIds, setSelectedComboIds] = useState<Record<string, string[]>>({});
  const [itemNotes, setItemNotes] = useState('');
  const [itemQty, setItemQty] = useState(1);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [orderNotes, setOrderNotes] = useState('');
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);

  const [splitMode, setSplitMode] = useState<'equal' | 'items'>('equal');
  const [selectedSplitQtyMap, setSelectedSplitQtyMap] = useState<Record<string, number>>({});
  const [splitPeopleCount, setSplitPeopleCount] = useState(2);
  const [splitTipPercent, setSplitTipPercent] = useState(0);
  const [includeCartInSplit, setIncludeCartInSplit] = useState(false);
  const [copiedPaymentKey, setCopiedPaymentKey] = useState<'alias' | 'cbu' | 'mp' | null>(null);

  const [qrPayments, setQrPayments] = useState<QrPaymentIntentRecord[]>([]);
  const [qrCheckoutBusy, setQrCheckoutBusy] = useState(false);
  const [activePaymentIntent, setActivePaymentIntent] = useState<QrPaymentIntentRecord | null>(null);

  const [guestFeedback, setGuestFeedback] = useState<GuestFeedbackRecord | null>(null);
  const [fbSelectedRating, setFbSelectedRating] = useState<number>(0);
  const [fbComment, setFbComment] = useState('');
  const [fbGuestName, setFbGuestName] = useState('');
  const [fbBusy, setFbBusy] = useState(false);
  const [fbMapsUrl, setFbMapsUrl] = useState('');
  const [fbCommentSaved, setFbCommentSaved] = useState(false);

  const { setReporterContext } = useErrorReporter();
  const [chatMessages, setChatMessages] = useState<ChatMessageRecord[]>([]);
  const [chatRagMeta, setChatRagMeta] = useState<RagRetrievalMeta | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  const {
    dinerUser,
    authBusy: dinerAuthBusy,
    authError: dinerAuthError,
    googleEnabled: dinerGoogleEnabled,
    clearAuthError: clearDinerAuthError,
    login: dinerLogin,
    register: dinerRegister,
    loginWithGoogle: dinerLoginWithGoogle,
    logout: dinerLogout,
    saveItem: saveDinerItem,
    removeSavedItem: removeDinerSavedItem,
    resolveQrToken,
    findSavedBranchItem,
    findSavedDishItem,
  } = useDinerSession();

  const [dinerAuthOpen, setDinerAuthOpen] = useState(false);
  const [dinerAuthHint, setDinerAuthHint] = useState<string | null>(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [pendingDinerSave, setPendingDinerSave] = useState<{
    branchId: number;
    productId?: number | null;
  } | null>(null);

  useEffect(() => {
    if (!dinerUser || !pendingDinerSave) return;
    const target = pendingDinerSave;
    setPendingDinerSave(null);
    void saveDinerItem({
      branchId: target.branchId,
      productId: target.productId ?? null,
    }).catch(() => {
      // Ignore duplicate / transient errors gracefully
    });
  }, [dinerUser, pendingDinerSave, saveDinerItem]);

  const handleToggleSaveCurrentBranch = useCallback(() => {
    if (!branch?.id) return;
    if (!dinerUser) {
      setPendingDinerSave({ branchId: branch.id, productId: null });
      setDinerAuthHint('Iniciá sesión para guardar este restaurante en tu lista personal.');
      setDinerAuthOpen(true);
      return;
    }
    const existing = findSavedBranchItem(branch.id);
    if (existing) {
      void removeDinerSavedItem(existing.id);
    } else {
      void saveDinerItem({ branchId: branch.id, productId: null });
    }
  }, [branch?.id, dinerUser, findSavedBranchItem, removeDinerSavedItem, saveDinerItem]);

  const handleToggleSaveDish = useCallback(
    (productId: number) => {
      if (!branch?.id) return;
      if (!dinerUser) {
        setPendingDinerSave({ branchId: branch.id, productId });
        setDinerAuthHint(
          'Iniciá sesión para guardar tus platos favoritos y compartir recomendaciones.',
        );
        setDinerAuthOpen(true);
        return;
      }
      const existing = findSavedDishItem(branch.id, productId);
      if (existing) {
        void removeDinerSavedItem(existing.id);
      } else {
        void saveDinerItem({ branchId: branch.id, productId });
      }
    },
    [branch?.id, dinerUser, findSavedDishItem, removeDinerSavedItem, saveDinerItem],
  );

  useEffect(() => {
    setReporterContext({
      sourceApp: 'qr',
      tenantId: tenant?.id || null,
      tenantName: tenant?.name || null,
      authToken: null,
      qrSessionId: session?.id || null,
    });
  }, [tenant?.id, tenant?.name, session?.id, setReporterContext]);

  const loadQRSession = useCallback(async (qrToken: string) => {
    const clean = qrToken.trim();
    if (!clean) {
      setLoading(false);
      setSession(null);
      setReservedMessage(null);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setIsOfflineReadOnly(false);
    setReservedMessage(null);
    setOrderFeedback(null);

    try {
      const res = await fetch('/api/public/qr-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrToken: clean }),
      });
      const data = await res.json();
      if (res.status === 403 || data.code === 'TABLE_RESERVED') {
        setSession(null);
        setReservedMessage(data.error || 'Mesa reservada, disculpe las molestias');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo cargar la mesa QR.');
      }

      setSession(data.session);
      setTenant(data.tenant);
      setPlanMeta(data.planMeta || null);
      setBranch(data.branch);
      setRoom(data.room);
      setTable(data.table);
      setCategories(data.categories || []);
      setProducts(data.products || []);
      setOrders(data.orders || []);
      setPromotions(data.promotions || []);
      setFlashOffers(data.flashOffers || []);
      setTableRequests(data.tableRequests || []);
      setQrPayments(data.qrPayments || []);
      setGuestFeedback(data.guestFeedback || null);
      if (data.guestFeedback) {
        setFbSelectedRating(data.guestFeedback.rating || 0);
        setFbComment(data.guestFeedback.comment || '');
        setFbGuestName(data.guestFeedback.guestName || '');
        if (data.guestFeedback.rating >= 4 && data.tenant?.googleMapsReviewUrl) {
          setFbMapsUrl(data.tenant.googleMapsReviewUrl);
        }
      } else {
        setFbSelectedRating(0);
        setFbComment('');
        setFbGuestName('');
        setFbMapsUrl('');
        setFbCommentSaved(false);
      }
      setChatMessages(data.session?.messagesJson || []);
      setCart([]);
      setSelectedCategoryId('all');

      if (data.planMeta?.features?.offlineMenuCache !== false) {
        saveOfflineCache(qrSessionCacheKey(clean), {
          session: data.session,
          tenant: data.tenant,
          planMeta: data.planMeta || null,
          branch: data.branch,
          room: data.room,
          table: data.table,
          categories: data.categories || [],
          products: data.products || [],
          orders: data.orders || [],
          flashOffers: data.flashOffers || [],
          tableRequests: data.tableRequests || [],
          qrPayments: data.qrPayments || [],
        });
      }

      const targetPath = `/qr/${encodeURIComponent(clean)}`;
      if (window.location.pathname !== targetPath) {
        window.history.replaceState({}, '', targetPath);
      }
    } catch (err) {
      const isNetworkIssue =
        (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
      if (isNetworkIssue) {
        const cached = readOfflineCache<{
          session: QRSession;
          tenant: Tenant;
          planMeta?: {
            code: string;
            name: string;
            monthlyPriceCents?: number;
            showSibericaBadge?: boolean;
            features: PlanFeatures;
          } | null;
          branch?: Branch | null;
          room?: DiningRoom | null;
          table: RestaurantTable;
          categories: Category[];
          products: Product[];
          orders: Order[];
          flashOffers?: FlashOfferRecord[];
          tableRequests: TableRequestRecord[];
          qrPayments: QrPaymentIntentRecord[];
        }>(qrSessionCacheKey(clean));
        if (cached?.data && cached.data.planMeta?.features?.offlineMenuCache !== false) {
          setSession(cached.data.session);
          setTenant(cached.data.tenant);
          setPlanMeta(cached.data.planMeta || null);
          setBranch(cached.data.branch || null);
          setRoom(cached.data.room || null);
          setTable(cached.data.table);
          setCategories(cached.data.categories || []);
          setProducts(cached.data.products || []);
          setOrders(cached.data.orders || []);
          setFlashOffers(cached.data.flashOffers || []);
          setTableRequests(cached.data.tableRequests || []);
          setQrPayments(cached.data.qrPayments || []);
          setIsOfflineReadOnly(true);
          setRequestNotice(
            `Sin conexión en tu teléfono: estás viendo la carta guardada en el dispositivo (${formatCachedTime(cached.savedAt)}). Necesitás internet para enviar el pedido a cocina.`,
          );
          return;
        }
      }
      setSession(null);
      setErrorMsg(err instanceof Error ? err.message : 'Error cargando mesa.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeToken) {
      void loadQRSession(activeToken);
    } else {
      setLoading(false);
    }
  }, [activeToken, loadQRSession]);

  useWebSocketRoom({
    mode: 'table',
    qrSessionId: session?.id,
    onEvent: (event, payload) => {
      if (event === 'ws:ready') {
        if ((payload as { reconnected?: boolean } | null)?.reconnected && activeToken) {
          void loadQRSession(activeToken);
        }
        return;
      }
      if (event === 'order:created' || event === 'order:status_changed') {
        const incoming = payload as Order;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === incoming.id);
          if (exists) {
            return prev.map((o) => (o.id === incoming.id ? incoming : o));
          }
          return [incoming, ...prev];
        });
      }
      if (event === 'table_request:created') {
        const incoming = payload as TableRequestRecord;
        setTableRequests((prev) => {
          if (prev.some((r) => r.id === incoming.id)) return prev;
          return [incoming, ...prev];
        });
      }
      if (event === 'table_request:resolved') {
        const resolved = payload as TableRequestRecord;
        setTableRequests((prev) => prev.filter((r) => r.id !== resolved.id));
      }
      if (event === 'qr_payment:created' && payload) {
        const incoming = payload as QrPaymentIntentRecord;
        setQrPayments((prev) =>
          prev.some((p) => p.id === incoming.id) ? prev : [incoming, ...prev],
        );
      }
      if (event === 'qr_payment:approved' && payload) {
        const approved = payload as QrPaymentIntentRecord;
        setQrPayments((prev) =>
          prev.some((p) => p.id === approved.id)
            ? prev.map((p) => (p.id === approved.id ? approved : p))
            : [approved, ...prev],
        );
        setActivePaymentIntent((prev) => (prev?.id === approved.id ? approved : prev));
        setRequestNotice(
          `Pago acreditado por ${formatARS(approved.totalCents)}. ¡Muchas gracias!`,
        );
        void loadQRSession(activeToken);
      }
      if (event === 'tenant:updated' && payload) {
        setTenant(payload as Tenant);
      }
      if (event === 'table:reset') {
        setOrders([]);
        setTableRequests([]);
        setQrPayments([]);
        setActivePaymentIntent(null);
        setGuestFeedback(null);
        setFbSelectedRating(0);
        setFbComment('');
        setFbCommentSaved(false);
        setCart([]);
        setChatMessages([]);
        setRequestNotice(null);
        setOrderFeedback(null);
        void loadQRSession(activeToken);
      }
      if (event === 'qr_payment:updated' && payload) {
        const updated = payload as QrPaymentIntentRecord;
        setQrPayments((prev) =>
          prev.some((p) => p.id === updated.id)
            ? prev.map((p) => (p.id === updated.id ? updated : p))
            : [updated, ...prev],
        );
        setActivePaymentIntent((prev) => (prev?.id === updated.id ? updated : prev));
      }
      if (event === 'tenant:payment_updated' && payload) {
        setTenant(payload as Tenant);
      }
      if (
        (event === 'menu:updated' || event === 'table:moved' || event === 'flash_offers:updated') &&
        activeToken
      ) {
        void loadQRSession(activeToken);
      }
    },
  });

  const waiterCalledPending = tableRequests.some(
    (r) => r.type === 'call_waiter' && r.status === 'pending',
  );
  const billRequestedPending = tableRequests.some(
    (r) => r.type === 'request_bill' && r.status === 'pending',
  );

  const handleTableRequest = async (type: TableRequestType, note = '') => {
    if (!session || requestBusy) return;
    setRequestBusy(type);
    setErrorMsg(null);
    setRequestNotice(null);
    try {
      const res = await fetch('/api/public/table-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrSessionId: session.id, type, note }),
      });
      const data = await res.json();
      if (res.status === 403 || data.code === 'TABLE_RESERVED') {
        setSession(null);
        setReservedMessage(data.error || 'Mesa reservada, disculpe las molestias');
        return;
      }
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar la solicitud.');
      const reqRow = data.request as TableRequestRecord;
      setTableRequests((prev) => {
        if (prev.some((r) => r.id === reqRow.id)) return prev;
        return [reqRow, ...prev];
      });
      setRequestNotice(
        type === 'call_waiter'
          ? 'Avisamos al mozo. Enseguida se acerca a tu mesa.'
          : note
            ? `Solicitamos tu cuenta (${note}). El mozo ya fue notificado.`
            : 'Solicitamos tu cuenta. El mozo te la acerca a la mesa.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error enviando aviso.');
    } finally {
      setRequestBusy(null);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return products.filter((p) => {
      if (!p.isAvailable) return false;
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.ingredientsJson.some((i) => i.toLowerCase().includes(q))
      );
    });
  }, [products, selectedCategoryId, searchQuery]);

  const openProductDetail = (product: Product) => {
    setDetailProduct(product);
    setSelectedVariantId(product.variantsJson[0]?.id);
    const defaultMods: string[] = [];
    for (const grp of product.modifierGroupsJson) {
      if (grp.required && grp.options[0]) {
        defaultMods.push(grp.options[0].id);
      }
    }
    setSelectedModIds(defaultMods);
    const defaultCombos: Record<string, string[]> = {};
    for (const grp of product.comboGroupsJson || []) {
      defaultCombos[grp.id] = grp.required && grp.options[0] ? [grp.options[0].id] : [];
    }
    setSelectedComboIds(defaultCombos);
    setItemNotes('');
    setItemQty(1);
  };

  const addConfiguredToCart = () => {
    if (!detailProduct) return;
    let unitPrice = detailProduct.priceCents;
    let variantName: string | undefined;
    if (detailProduct.variantsJson.length > 0) {
      const chosen =
        detailProduct.variantsJson.find((v) => v.id === selectedVariantId) ||
        detailProduct.variantsJson[0];
      unitPrice += chosen.priceDeltaCents;
      variantName = chosen.name;
    }

    const modifiersSummary: string[] = [];
    for (const grp of detailProduct.modifierGroupsJson) {
      for (const opt of grp.options) {
        if (selectedModIds.includes(opt.id)) {
          unitPrice += opt.priceDeltaCents;
          modifiersSummary.push(opt.name);
        }
      }
    }

    const comboOptionIds: string[] = [];
    const comboSummary: string[] = [];
    for (const grp of detailProduct.comboGroupsJson || []) {
      const picked = selectedComboIds[grp.id] || [];
      for (const opt of grp.options) {
        if (picked.includes(opt.id)) {
          unitPrice += Math.max(0, opt.extraPriceCents || 0);
          comboOptionIds.push(opt.id);
          comboSummary.push(`${grp.name}: ${opt.productName}`);
        }
      }
    }

    const lineKey = `${detailProduct.id}:${selectedVariantId || ''}:${selectedModIds.slice().sort().join(',')}:${comboOptionIds.slice().sort().join(',')}:${itemNotes.trim()}`;
    setCart((prev) => {
      const existing = prev.find((l) => l.key === lineKey);
      if (existing) {
        return prev.map((l) =>
          l.key === lineKey ? { ...l, quantity: l.quantity + itemQty } : l,
        );
      }
      return [
        ...prev,
        {
          key: lineKey,
          product: detailProduct,
          variantId: selectedVariantId,
          variantName,
          modifierOptionIds: selectedModIds,
          modifiersSummary,
          comboOptionIds,
          comboSummary,
          unitPriceCents: Math.max(0, unitPrice),
          quantity: itemQty,
          notes: itemNotes.trim(),
        },
      ];
    });
    setDetailProduct(null);
  };

  const addProposalToCart = (proposal: ProposedCartItem) => {
    const product = products.find((p) => p.id === proposal.productId);
    if (!product || !product.isAvailable) return;
    const key = `${product.id}:${proposal.variantId || ''}:${proposal.notes || ''}`;
    setCart((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) =>
          l.key === key ? { ...l, quantity: l.quantity + proposal.quantity } : l,
        );
      }
      return [
        ...prev,
        {
          key,
          product,
          variantId: proposal.variantId,
          variantName: proposal.variantName,
          modifierOptionIds: proposal.modifierOptionIds || [],
          modifiersSummary: proposal.modifiersSummary || [],
          unitPriceCents: proposal.unitPriceCents,
          quantity: proposal.quantity,
          notes: proposal.notes || '',
        },
      ];
    });
  };

  const updateCartQuantity = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => (line.key === key ? { ...line, quantity: line.quantity + delta } : line))
        .filter((line) => line.quantity > 0),
    );
  };

  const cartCount = useMemo(() => cart.reduce((acc, c) => acc + c.quantity, 0), [cart]);
  const cartTotalCents = useMemo(
    () => cart.reduce((acc, c) => acc + c.unitPriceCents * c.quantity, 0),
    [cart],
  );
  const activeTableOrdersTotalCents = useMemo(
    () =>
      orders
        .filter((o) => o.status !== 'Rejected' && o.status !== 'Cancelled')
        .reduce((acc, o) => acc + o.totalCents, 0),
    [orders],
  );
  const unpaidOrdersTotalCents = useMemo(
    () =>
      orders
        .filter(
          (o) =>
            o.status !== 'Rejected' && o.status !== 'Cancelled' && o.paymentStatus === 'unpaid',
        )
        .reduce((acc, o) => acc + o.totalCents, 0),
    [orders],
  );
  const approvedQrPaidCents = useMemo(
    () =>
      qrPayments
        .filter((p) => p.status === 'approved')
        .reduce((acc, p) => acc + p.amountCents, 0),
    [qrPayments],
  );
  const remainingUnpaidCents = Math.max(0, unpaidOrdersTotalCents - approvedQrPaidCents);
  const isSessionFullyPaid =
    activeTableOrdersTotalCents > 0 && remainingUnpaidCents === 0;

  const splitBaseCents = useMemo(() => {
    const useCart = includeCartInSplit || (activeTableOrdersTotalCents === 0 && cartTotalCents > 0);
    return activeTableOrdersTotalCents + (useCart ? cartTotalCents : 0);
  }, [activeTableOrdersTotalCents, cartTotalCents, includeCartInSplit]);
  const splitTipCents = Math.round((splitBaseCents * splitTipPercent) / 100);
  const splitTotalCents = splitBaseCents + splitTipCents;
  const splitPerPersonCents =
    splitTotalCents > 0 ? Math.ceil(splitTotalCents / Math.max(1, splitPeopleCount)) : 0;

  const aggregatedSplitItems = useMemo(() => {
    const rows: Array<{
      key: string;
      name: string;
      unitPriceCents: number;
      maxQty: number;
      itemKeys: string[];
    }> = [];
    const byKey = new Map<string, (typeof rows)[number]>();
    for (const ord of orders) {
      if (ord.status === 'Rejected' || ord.status === 'Cancelled') continue;
      for (const it of ord.itemsJson) {
        const key = `${it.productName}__${it.unitPriceCents}`;
        const existing = byKey.get(key);
        const orderItemKey = `${ord.id}:${it.id}`;
        if (existing) {
          existing.maxQty += it.quantity;
          existing.itemKeys.push(orderItemKey);
        } else {
          const itemRow = {
            key,
            name: it.productName,
            unitPriceCents: it.unitPriceCents,
            maxQty: it.quantity,
            itemKeys: [orderItemKey],
          };
          byKey.set(key, itemRow);
          rows.push(itemRow);
        }
      }
    }
    return rows;
  }, [orders]);

  const itemizedSubtotalCents = useMemo(
    () =>
      aggregatedSplitItems.reduce((acc, row) => {
        const qty = Math.min(row.maxQty, selectedSplitQtyMap[row.key] || 0);
        return acc + row.unitPriceCents * qty;
      }, 0),
    [aggregatedSplitItems, selectedSplitQtyMap],
  );
  const itemizedTipCents = Math.round((itemizedSubtotalCents * splitTipPercent) / 100);
  const itemizedTotalCents = itemizedSubtotalCents + itemizedTipCents;

  const activeAutoPromos = useMemo(
    () => getActiveAutoPromotions(promotions, 'dine_in'),
    [promotions],
  );
  const upcomingTodayPromos = useMemo(() => {
    const { dayOfWeek, hour } = getClientArgentinaTimeParts();
    return (promotions || []).filter((p) => {
      if (!p.isActive || p.code.trim() !== '') return false;
      if (p.channel !== 'all' && p.channel !== 'dine_in') return false;
      const days = Array.isArray(p.daysOfWeekJson) ? p.daysOfWeekJson : [];
      if (days.length > 0 && !days.includes(dayOfWeek)) return false;
      return hour < p.startHour;
    });
  }, [promotions]);

  const qrFeatures = planMeta?.features || null;
  const allowAi = qrFeatures ? qrFeatures.aiAssistant : true;
  const allowTableRequests = qrFeatures ? qrFeatures.tableRequestsQr : true;
  const allowDigitalPayments = qrFeatures ? qrFeatures.digitalPayments : true;
  const allowQrSelfCheckout = qrFeatures ? Boolean(qrFeatures.qrSelfCheckout) : false;
  const allowGuestFeedback = qrFeatures ? Boolean(qrFeatures.guestFeedbackAndMaps) : false;
  const allowPromotions = qrFeatures ? Boolean(qrFeatures.promotionsAndCoupons) : true;
  const allowFlashOffers = qrFeatures ? Boolean(qrFeatures.flashOffers) : true;
  const showSibericaBadge = Boolean(
    planMeta?.showSibericaBadge || planMeta?.monthlyPriceCents === 0,
  );

  const hasPendingFlashOffers = useMemo(
    () =>
      allowFlashOffers &&
      (flashOffers || []).some((o) => o.isActive && Date.parse(o.endsAt) > Date.now()),
    [allowFlashOffers, flashOffers],
  );

  useEffect(() => {
    if (!hasPendingFlashOffers) return;
    setFlashNowMs(Date.now());
    const timer = window.setInterval(() => {
      setFlashNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasPendingFlashOffers]);

  const liveFlashOffers = useMemo(() => {
    if (!allowFlashOffers) return [];
    return (flashOffers || []).filter((o) =>
      isClientFlashOfferLive(o, {
        channel: 'dine_in',
        branchId: branch?.id ?? null,
        nowMs: flashNowMs,
      }),
    );
  }, [allowFlashOffers, flashOffers, branch?.id, flashNowMs]);

  const flashPreview = useMemo(
    () =>
      evaluateClientCartFlashOffers({
        flashOffers: liveFlashOffers,
        items: cart.map((c) => ({
          productId: c.product.id,
          unitPriceCents: c.unitPriceCents,
          quantity: c.quantity,
        })),
        channel: 'dine_in',
        branchId: branch?.id ?? null,
        nowMs: flashNowMs,
      }),
    [liveFlashOffers, cart, branch?.id, flashNowMs],
  );

  const promoPreview = useMemo(
    () =>
      previewPromotionDiscount({
        promotions,
        channel: 'dine_in',
        subtotalCents: Math.max(0, cartTotalCents - flashPreview.totalFlashDiscountCents),
        items: cart.map((c) => ({ unitPriceCents: c.unitPriceCents, quantity: c.quantity })),
        promoCode: promoCodeInput,
      }),
    [promotions, cartTotalCents, flashPreview.totalFlashDiscountCents, cart, promoCodeInput],
  );

  const detailUnitPriceCents = useMemo(() => {
    if (!detailProduct) return 0;
    let price = detailProduct.priceCents;
    if (detailProduct.variantsJson.length > 0) {
      const chosen =
        detailProduct.variantsJson.find((v) => v.id === selectedVariantId) ||
        detailProduct.variantsJson[0];
      price += chosen.priceDeltaCents;
    }
    for (const grp of detailProduct.modifierGroupsJson) {
      for (const opt of grp.options) {
        if (selectedModIds.includes(opt.id)) {
          price += opt.priceDeltaCents;
        }
      }
    }
    for (const grp of detailProduct.comboGroupsJson || []) {
      const picked = selectedComboIds[grp.id] || [];
      for (const opt of grp.options) {
        if (picked.includes(opt.id)) {
          price += Math.max(0, opt.extraPriceCents || 0);
        }
      }
    }
    return Math.max(0, price);
  }, [detailProduct, selectedVariantId, selectedModIds, selectedComboIds]);

  const hasMercadoPago = Boolean(
    allowDigitalPayments &&
      tenant?.mercadoPagoEnabled &&
      (tenant.mercadoPagoAccount?.trim() ||
        tenant.mercadoPagoLink?.trim() ||
        tenant.hasMercadoPagoApiToken),
  );
  const hasTransferAlias = Boolean(
    allowDigitalPayments && (tenant?.transferAlias?.trim() || tenant?.transferCbu?.trim()),
  );
  const mercadoPagoSafeUrl = useMemo(() => {
    const raw = tenant?.mercadoPagoLink?.trim() || '';
    if (!raw) return null;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
      return null;
    }
  }, [tenant?.mercadoPagoLink]);

  const safeExternalUrl = (raw?: string | null): string | null => {
    const val = (raw || '').trim();
    if (!val) return null;
    if (val.startsWith('/') && !val.startsWith('//')) return val;
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
    } catch {
      return null;
    }
  };

  const handleCopyPaymentField = (key: 'alias' | 'cbu' | 'mp', value: string) => {
    if (!value.trim()) return;
    void navigator.clipboard?.writeText(value.trim());
    setCopiedPaymentKey(key);
    window.setTimeout(() => {
      setCopiedPaymentKey((prev) => (prev === key ? null : prev));
    }, 2200);
  };

  const handleCreateQrCheckout = async (checkoutMode: 'full' | 'split_equal' | 'selected_items') => {
    if (!session || qrCheckoutBusy) return;
    setQrCheckoutBusy(true);
    setErrorMsg(null);
    try {
      const selectedItemKeys: string[] = [];
      if (checkoutMode === 'selected_items') {
        for (const row of aggregatedSplitItems) {
          if ((selectedSplitQtyMap[row.key] || 0) > 0) {
            selectedItemKeys.push(...row.itemKeys);
          }
        }
      }
      const baseForTip =
        checkoutMode === 'selected_items'
          ? itemizedSubtotalCents
          : checkoutMode === 'split_equal'
            ? Math.ceil(remainingUnpaidCents / Math.max(1, splitPeopleCount))
            : remainingUnpaidCents;
      const tipPesos = Math.round((baseForTip * splitTipPercent) / 100 / 100);
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `mp-${crypto.randomUUID()}`
          : `mp-${Date.now()}`;

      const res = await fetch('/api/public/qr-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrSessionId: session.id,
          mode: checkoutMode,
          splitPeopleCount: checkoutMode === 'split_equal' ? splitPeopleCount : 1,
          itemKeys: selectedItemKeys,
          tipPesos,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo iniciar el checkout.');
      const intent = data.intent as QrPaymentIntentRecord;
      setActivePaymentIntent(intent);
      setQrPayments((prev) =>
        prev.some((p) => p.id === intent.id) ? prev : [intent, ...prev],
      );
      setRequestNotice(
        `Link de cobro generado por ${formatARS(intent.totalCents)}. Abrí Mercado Pago para completar el pago.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando cobro online.');
    } finally {
      setQrCheckoutBusy(false);
    }
  };

  const handleSubmitQuickFeedback = async (
    ratingValue: number,
    overrideComment?: string,
    overrideName?: string,
  ) => {
    if (!session || fbBusy) return;
    setFbBusy(true);
    setErrorMsg(null);
    setFbSelectedRating(ratingValue);
    try {
      const res = await fetch('/api/public/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrSessionId: session.id,
          rating: ratingValue,
          comment: overrideComment !== undefined ? overrideComment : fbComment,
          guestName: overrideName !== undefined ? overrideName : fbGuestName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar tu calificación.');
      setGuestFeedback(data.feedback);
      setFbMapsUrl(data.googleMapsReviewUrl || '');
      if (overrideComment !== undefined) {
        setFbCommentSaved(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error enviando calificación.');
    } finally {
      setFbBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!session || cart.length === 0 || submittingOrder) return;
    setSubmittingOrder(true);
    setErrorMsg(null);
    setOrderFeedback(null);

    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `ord-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const res = await fetch('/api/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrSessionId: session.id,
          idempotencyKey,
          customerNotes: orderNotes.trim(),
          promoCode: promoCodeInput.trim() || undefined,
          items: cart.map((line) => ({
            productId: line.product.id,
            quantity: line.quantity,
            variantId: line.variantId,
            modifierOptionIds: line.modifierOptionIds,
            comboOptionIds: line.comboOptionIds,
            notes: line.notes,
          })),
        }),
      });
      const data = await res.json();
      if (res.status === 403 || data.code === 'TABLE_RESERVED') {
        setSession(null);
        setReservedMessage(data.error || 'Mesa reservada, disculpe las molestias');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo enviar tu pedido.');
      }

      const created = data.order as Order;
      setOrders((prev) => {
        if (prev.some((o) => o.id === created.id)) return prev;
        return [created, ...prev];
      });
      setCart([]);
      setOrderNotes('');
      setPromoCodeInput('');
      setCartDrawerOpen(false);
      setOrderFeedback(`Pedido #${created.id} enviado a cocina. Podés seguir su estado en vivo.`);
      setMobileSection('orders');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error enviando pedido.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleSendChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !chatInput.trim() || sendingChat) return;
    const text = chatInput.trim();
    setChatInput('');
    setSendingChat(true);

    const optimisticUser: ChatMessageRecord = {
      id: `local-${Date.now()}`,
      role: 'user',
      text,
      createdAt: new Date().toISOString(),
    };
    setChatMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await fetch('/api/public/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrSessionId: session.id, message: text }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'El asistente no pudo responder.');
      }
      if (data.ragMeta) setChatRagMeta(data.ragMeta as RagRetrievalMeta);
      const replyMsg: ChatMessageRecord = {
        id: `ai-${Date.now()}`,
        role: 'assistant',
        text: data.reply,
        proposedItems: data.proposedItems || [],
        createdAt: new Date().toISOString(),
      };
      setChatMessages((prev) => [...prev, replyMsg]);
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text:
            err instanceof Error
              ? err.message
              : 'Ocurrió un problema consultando la carta. Podés elegir tus platos directamente.',
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSendingChat(false);
    }
  };

  if (!loading && reservedMessage) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl border border-violet-200 bg-white p-7 text-center shadow-xs sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-700">
            <CalendarX2 className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-slate-900">{reservedMessage}</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Esta mesa se encuentra reservada en este momento. Consultá con el personal del salón
            para verificar tu reserva o ubicarte en otra mesa disponible.
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => void loadQRSession(activeToken)}
              className="min-h-[42px] w-full rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Volver a verificar disponibilidad
            </button>
            <button
              type="button"
              onClick={() => {
                setReservedMessage(null);
                setActiveToken('');
                setManualTokenInput('');
                window.history.replaceState({}, '', '/qr');
              }}
              className="min-h-[40px] w-full rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Ingresar otro código QR
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!loading && !session) {
    return (
      <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex flex-col justify-between p-4 sm:p-6">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2">
          <a href="/" className="whitespace-nowrap shrink-0">
            <SibericaLogo variant="light" size="sm" moduleLabel="· Carta QR" />
          </a>
          {dinerUser ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-bold text-[#061B36]">
                <User className="h-3.5 w-3.5 text-blue-700" />
                {dinerUser.displayName.split(' ')[0]}
              </span>
              <button
                type="button"
                onClick={() => void dinerLogout()}
                aria-label="Cerrar sesión"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCE5F0] bg-white text-slate-600 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDinerAuthHint(null);
                setDinerAuthOpen(true);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-bold text-[#061B36] hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <User className="h-3.5 w-3.5 text-blue-700" />
              Ingresar
            </button>
          )}
        </div>

        <div className="mx-auto w-full max-w-md rounded-2xl border border-[#DCE5F0] bg-white p-6 shadow-xs sm:p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#061B36] text-sky-400">
            <QrCode className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-display text-xl font-extrabold tracking-tight text-[#061B36]">
            Abrir Carta de Mesa
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Escaneá el código QR impreso en la mesa o ingresá el token QR generado desde el panel de
            administración del restaurante.
          </p>

          {errorMsg && (
            <div className="mt-4">
              <InlineErrorAlert message={errorMsg} onClear={() => setErrorMsg(null)} />
            </div>
          )}

          <button
            type="button"
            onClick={() => setQrScannerOpen(true)}
            className="mt-5 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-sm font-extrabold text-[#061B36] hover:bg-amber-400 transition-colors"
          >
            <Camera className="h-4 w-4" />
            Escanear QR con cámara
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setActiveToken(manualTokenInput.trim());
            }}
            className="mt-4 space-y-3 border-t border-slate-100 pt-4"
          >
            <label className="block text-xs font-semibold text-slate-700">
              O ingresá el Token QR de la Mesa
              <input
                type="text"
                required
                value={manualTokenInput}
                onChange={(e) => setManualTokenInput(e.target.value)}
                placeholder="Ej: qr-1-m-01-a1b2c3"
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm text-[#061B36] focus:border-blue-700 focus:outline-none"
              />
            </label>
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-[#061B36] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
            >
              Abrir Carta Digital
            </button>
          </form>
        </div>

        <p className="text-center text-xs text-slate-500">
          ¿Sos administrador del restaurante?{' '}
          <a href="/admin" className="font-semibold text-blue-700 hover:underline">
            Generá mesas y códigos QR en Admin
          </a>
        </p>

        <DinerAuthModal
          isOpen={dinerAuthOpen}
          onClose={() => {
            setDinerAuthOpen(false);
            setDinerAuthHint(null);
          }}
          googleEnabled={dinerGoogleEnabled}
          authBusy={dinerAuthBusy}
          authError={dinerAuthError}
          contextHint={dinerAuthHint}
          onClearError={clearDinerAuthError}
          onLogin={dinerLogin}
          onRegister={dinerRegister}
          onLoginWithGoogle={dinerLoginWithGoogle}
        />

        <DinerQrScannerModal
          isOpen={qrScannerOpen}
          onClose={() => setQrScannerOpen(false)}
          dinerUser={dinerUser}
          onOpenAuth={() => {
            setDinerAuthHint('Iniciá sesión para escanear códigos QR desde tu cuenta SIBERICA.');
            setDinerAuthOpen(true);
          }}
          onResolveQr={resolveQrToken}
          onNavigateToQr={(resolved) => setActiveToken(resolved.qrToken)}
        />
      </div>
    );
  }

  if (loading || !session || !tenant || !table) {
    return (
      <div className="min-h-screen bg-[#F3F6FA] flex items-center justify-center p-6">
        <div className="rounded-2xl border border-[#DCE5F0] bg-white px-6 py-5 text-sm font-medium text-slate-600 shadow-xs">
          Cargando carta digital del restaurante...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] pb-24 lg:pb-10">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#061B36] text-white">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <SibericaLogoMark size={32} />
            <div className="min-w-0">
              <p className="truncate font-display text-base font-extrabold tracking-tight text-white sm:text-lg">
                {tenant.name}
              </p>
              <p className="truncate text-xs text-slate-400">
                Mesa <span className="font-mono font-bold text-sky-400">{table.code}</span>
                {room ? ` · ${room.name}` : ''}
                {branch ? ` · ${branch.name}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {branch && (
              <button
                type="button"
                onClick={handleToggleSaveCurrentBranch}
                aria-label={
                  dinerUser && findSavedBranchItem(branch.id)
                    ? 'Quitar restaurante de favoritos'
                    : 'Guardar restaurante'
                }
                title={
                  dinerUser && findSavedBranchItem(branch.id)
                    ? 'Restaurante guardado'
                    : 'Guardar local en mis favoritos'
                }
                className={`inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl border transition-colors shrink-0 ${
                  dinerUser && findSavedBranchItem(branch.id)
                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-300'
                    : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Heart
                  className={`h-4 w-4 ${
                    dinerUser && findSavedBranchItem(branch.id) ? 'fill-rose-400 text-rose-400' : ''
                  }`}
                />
              </button>
            )}

            {dinerUser ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href="/go"
                  title={`Cuenta ${dinerUser.displayName} · Ver Mis Guardados`}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-sky-400/35 bg-blue-600/20 px-2.5 text-xs font-bold text-sky-100 hover:bg-blue-600/30 whitespace-nowrap shrink-0"
                >
                  <User className="h-3.5 w-3.5 text-sky-300" />
                  <span className="hidden sm:inline max-w-[85px] truncate">
                    {dinerUser.displayName.split(' ')[0]}
                  </span>
                </a>
                <button
                  type="button"
                  onClick={() => void dinerLogout()}
                  aria-label="Cerrar sesión"
                  title="Cerrar sesión"
                  className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDinerAuthHint(
                    'Iniciá sesión para guardar platos y locales en tu cuenta SIBERICA.',
                  );
                  setDinerAuthOpen(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <User className="h-3.5 w-3.5 text-sky-400" />
                <span className="hidden sm:inline">Ingresar</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className="relative inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 shrink-0"
            >
              <ShoppingBag className="h-4 w-4 text-sky-400" />
              <span className="font-mono tabular-nums">{cartCount}</span>
            </button>
          </div>
        </div>

        {/* Mobile Section Switcher */}
        <div className="mx-auto flex max-w-[1280px] border-t border-slate-800/80 px-4 lg:hidden">
          {(
            [
              { id: 'menu' as const, label: 'Carta', count: products.length },
              ...(allowAi ? [{ id: 'ai' as const, label: 'Asistente IA', count: null }] : []),
              { id: 'orders' as const, label: 'Mis Pedidos', count: orders.length },
            ]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileSection(tab.id)}
              className={`flex-1 border-b-2 py-2.5 text-xs font-semibold transition-colors ${
                mobileSection === tab.id
                  ? 'border-sky-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
              {tab.count !== null ? ` (${tab.count})` : ''}
            </button>
          ))}
        </div>
      </header>

      <div className="mx-auto max-w-[1280px] px-4 py-4 sm:px-6">
        {showSibericaBadge && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2 text-xs text-slate-600 shadow-xs">
            <span className="inline-flex items-center gap-1.5">
              <Store className="h-3.5 w-3.5 text-blue-700 shrink-0" />
              <span>
                Con tecnología <strong className="text-[#061B36]">SIBERICA</strong>
              </span>
            </span>
            <a
              href="/go"
              className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline whitespace-nowrap"
            >
              Ver más locales en SIBERICA Go
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}
        {/* WAITER CALL & BILL REQUEST ACTION BAR */}
        <div className="mb-4 grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:justify-between rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
          <div className="hidden sm:block">
            <p className="text-xs font-bold text-slate-900">Atención en Mesa {table.code}</p>
            <p className="text-[11px] text-slate-500">
              {allowTableRequests
                ? 'Avisale al salón en un toque si necesitás asistencia o la cuenta.'
                : allowDigitalPayments || allowQrSelfCheckout
                  ? 'Revisá tus pedidos, calculá la división de cuenta o consultá medios de pago.'
                  : 'Explorá la carta, enviá pedidos desde tu mesa y calculá la división de cuenta.'}
            </p>
          </div>
          <div className="col-span-2 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {allowTableRequests && (
              <>
                <button
                  type="button"
                  disabled={waiterCalledPending || requestBusy === 'call_waiter'}
                  onClick={() => void handleTableRequest('call_waiter')}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    waiterCalledPending
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <BellRing className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>{waiterCalledPending ? 'Mozo avisado' : 'Llamar al mozo'}</span>
                </button>

                <button
                  type="button"
                  disabled={billRequestedPending || requestBusy === 'request_bill'}
                  onClick={() => void handleTableRequest('request_bill')}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    billRequestedPending
                      ? 'border-sky-300 bg-sky-50 text-blue-900'
                      : 'border-blue-700 bg-blue-700 text-white hover:bg-blue-800'
                  }`}
                >
                  <Receipt className="h-4 w-4 shrink-0" />
                  <span>{billRequestedPending ? 'Cuenta solicitada' : 'Pedir la cuenta'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setMobileSection('orders');
                window.setTimeout(() => {
                  document
                    .getElementById('qr-split-bill-card')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 60);
              }}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              <Calculator className="h-4 w-4 text-blue-700 shrink-0" />
              <span>Dividir cuenta</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileSection('orders');
                window.setTimeout(() => {
                  document
                    .getElementById('qr-payment-methods-card')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 60);
              }}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              <CreditCard className="h-4 w-4 text-blue-700 shrink-0" />
              <span>Medios de pago</span>
            </button>
          </div>
        </div>

        {isOfflineReadOnly && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950">
            <span>
              Modo lectura sin señal: podés consultar platos, alérgenos y precios guardados localmente. Reconectate para enviar pedidos o pagar.
            </span>
            <button
              type="button"
              onClick={() => void loadQRSession(activeToken)}
              className="shrink-0 rounded-xl bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800"
            >
              Reintentar
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="mb-4">
            <InlineErrorAlert message={errorMsg} onClear={() => setErrorMsg(null)} />
          </div>
        )}
        {requestNotice && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
            <BellRing className="h-4 w-4 shrink-0 text-amber-700" />
            <span>{requestNotice}</span>
          </div>
        )}
        {orderFeedback && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{orderFeedback}</span>
          </div>
        )}

        {liveFlashOffers.length > 0 && (
          <div className="mb-4 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 px-4 py-3 text-xs text-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-orange-800">
                <Zap className="h-4 w-4 text-orange-600" />
                Ofertas Flash en Vivo
              </span>
              <span className="font-semibold text-amber-900">Se aplican al instante en tu carrito</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-0.5 no-scrollbar">
              {liveFlashOffers.map((fo) => {
                const rem = getClientRemainingFlashUnits(fo);
                return (
                  <div
                    key={fo.id}
                    className="shrink-0 rounded-xl border border-amber-200 bg-white px-3 py-2 space-y-0.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-[#061B36] px-1.5 py-0.5 text-[10px] font-extrabold text-amber-300">
                        {formatClientFlashBadge(fo)}
                      </span>
                      <span className="font-bold text-slate-900">{fo.title}</span>
                    </div>
                    <p className="text-[11px] font-semibold text-orange-800 tabular-nums">
                      Termina en {formatFlashCountdown(fo.endsAt, flashNowMs)}
                      {rem !== null ? ` · Quedan ${rem} u.` : ''}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {allowPromotions && activeAutoPromos.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
            <Tag className="h-4 w-4 shrink-0 text-amber-700" />
            <span className="font-bold">Promos activas ahora:</span>
            {activeAutoPromos.map((pr) => (
              <span
                key={pr.id}
                className="rounded-lg border border-amber-200 bg-white px-2.5 py-0.5 font-semibold text-amber-900"
              >
                {pr.name} ({pr.startHour}h–{pr.endHour}h)
              </span>
            ))}
          </div>
        ) : allowPromotions && upcomingTodayPromos.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2 text-xs text-slate-700">
            <Tag className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span className="font-semibold">Hoy más tarde:</span>
            {upcomingTodayPromos.map((pr) => (
              <span
                key={pr.id}
                className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-900"
              >
                {pr.name} ({pr.startHour}h–{pr.endHour}h)
              </span>
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section
            className={`lg:col-span-7 space-y-5 ${mobileSection === 'menu' ? 'block' : 'hidden lg:block'}`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar plato o ingrediente..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none sm:max-w-xs"
              />
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    selectedCategoryId === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Toda la carta
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selectedCategoryId === cat.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <UtensilsCrossed className="mx-auto h-8 w-8 text-slate-400" />
                <h2 className="mt-3 text-base font-bold text-slate-900">
                  {products.length === 0 ? 'Carta en preparación' : 'Sin resultados'}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {products.length === 0
                    ? 'Este restaurante todavía no cargó platos en la carta.'
                    : 'Probá con otro término o seleccioná otra categoría.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {filteredProducts.map((product) => {
                  const matchedFlash = getBestProductFlashOffer(
                    liveFlashOffers,
                    product.id,
                    product.priceCents,
                    'dine_in',
                    branch?.id ?? null,
                    flashNowMs,
                  );
                  const flashUnitCents = matchedFlash
                    ? computeClientFlashUnitPricing(matchedFlash, product.priceCents)
                        .flashUnitPriceCents
                    : null;
                  const flashRem = matchedFlash
                    ? getClientRemainingFlashUnits(matchedFlash)
                    : null;
                  return (
                    <article
                      key={product.id}
                      className={`flex gap-3.5 rounded-2xl border bg-white p-3.5 transition-all ${
                        product.isAvailable
                          ? matchedFlash
                            ? 'border-amber-300 hover:border-amber-400 hover:shadow-[0_6px_18px_-6px_rgba(15,23,42,0.08)]'
                            : 'border-slate-200/90 hover:border-blue-700/40 hover:shadow-[0_6px_18px_-6px_rgba(15,23,42,0.08)]'
                          : 'border-slate-200/80 bg-slate-50 opacity-65'
                      }`}
                    >
                      <ProductThumbnail imageUrl={product.imageUrl} name={product.name} />
                      <div className="flex min-w-0 flex-1 flex-col justify-between">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="font-display text-sm font-bold text-slate-900 leading-snug">
                                {product.name}
                              </h3>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                {product.isCombo && (
                                  <span className="inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                                    Combo Armable
                                  </span>
                                )}
                                {matchedFlash && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-orange-100 px-1.5 py-0.5 text-[10px] font-extrabold text-orange-800 tabular-nums">
                                    <Zap className="h-3 w-3" />
                                    {formatClientFlashBadge(matchedFlash)}
                                    {flashRem !== null ? ` · ${flashRem} u.` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                            {flashUnitCents !== null ? (
                              <div className="shrink-0 text-right tabular-nums">
                                <p className="font-mono text-[11px] text-slate-400 line-through">
                                  {formatARS(product.priceCents)}
                                </p>
                                <p className="font-mono text-sm font-extrabold text-orange-700">
                                  {formatARS(flashUnitCents)}
                                </p>
                              </div>
                            ) : (
                              <span className="font-mono text-sm font-bold text-blue-700 tabular-nums shrink-0">
                                {formatARS(product.priceCents)}
                              </span>
                            )}
                          </div>
                        {product.description && (
                          <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                            {product.description}
                          </p>
                        )}
                        {product.allergensJson.length > 0 && (
                          <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                            Alérgenos: {product.allergensJson.join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums">
                          <Clock className="h-3 w-3" />
                          {product.prepMinutes} min
                        </span>
                        <div className="flex items-center gap-1.5">
                          {branch && (
                            <button
                              type="button"
                              onClick={() => handleToggleSaveDish(product.id)}
                              aria-label={
                                dinerUser && findSavedDishItem(branch.id, product.id)
                                  ? `Quitar ${product.name} de guardados`
                                  : `Guardar ${product.name} en favoritos`
                              }
                              title={
                                dinerUser && findSavedDishItem(branch.id, product.id)
                                  ? 'Plato guardado'
                                  : 'Guardar plato'
                              }
                              className={`inline-flex h-[34px] w-[34px] items-center justify-center rounded-xl border transition-colors ${
                                dinerUser && findSavedDishItem(branch.id, product.id)
                                  ? 'border-blue-700 bg-blue-50 text-blue-700'
                                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-blue-700'
                              }`}
                            >
                              <Bookmark
                                className={`h-3.5 w-3.5 ${
                                  dinerUser && findSavedDishItem(branch.id, product.id)
                                    ? 'fill-blue-700'
                                    : ''
                                }`}
                              />
                            </button>
                          )}
                          {product.isAvailable ? (
                            <button
                              type="button"
                              onClick={() => openProductDetail(product)}
                              className="min-h-[34px] rounded-xl bg-blue-700 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
                            >
                              Agregar
                            </button>
                          ) : (
                            <span className="text-xs font-semibold text-slate-500">Sin stock</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                  );
                })}
              </div>
            )}
          </section>

          <aside className="lg:col-span-5 space-y-5">
            {allowAi && (
              <div
                className={`rounded-2xl border border-slate-200 bg-white shadow-xs flex flex-col ${
                  mobileSection === 'ai' ? 'flex' : 'hidden lg:flex'
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-blue-700" />
                    <h2 className="text-sm font-bold text-slate-900">Asistente IA de Mesa</h2>
                  </div>
                  <span className="font-mono text-[10px] font-medium text-slate-500">
                    {chatRagMeta
                      ? `Carta inteligente · ${chatRagMeta.retrievedChunks}/${chatRagMeta.totalIndexedChunks} platos`
                      : 'Carta verificada'}
                  </span>
                </div>

                <div className="max-h-[340px] min-h-[220px] flex-1 space-y-3 overflow-y-auto p-4">
                  {chatMessages.length === 0 && (
                    <div className="rounded-xl bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
                      Consultame por ingredientes, opciones sin TACC o pedime recomendaciones según lo
                      cargado en <strong>{tenant.name}</strong>.
                    </div>
                  )}

                  {chatMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          msg.role === 'user'
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {msg.text}
                      </div>

                      {msg.proposedItems && msg.proposedItems.length > 0 && (
                        <div className="mt-2 w-full max-w-[92%] space-y-1.5">
                          {msg.proposedItems.map((prop, idx) => (
                            <div
                              key={`${prop.productId}-${idx}`}
                              className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-900">
                                  {prop.quantity}× {prop.productName}
                                </p>
                                <p className="font-mono text-[11px] text-blue-800 tabular-nums">
                                  {formatARS(prop.lineTotalCents)}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => addProposalToCart(prop)}
                                className="shrink-0 rounded-lg bg-blue-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                              >
                                + Carrito
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}

                  {sendingChat && (
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Bot className="h-3.5 w-3.5 text-blue-700" />
                      Consultando carta...
                    </div>
                  )}
                </div>

                <form
                  onSubmit={(e) => void handleSendChat(e)}
                  className="flex items-center gap-2 border-t border-slate-100 p-3"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ej: ¿Qué platos sin gluten tienen?"
                    className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sendingChat || !chatInput.trim()}
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl bg-blue-700 px-3 text-white hover:bg-blue-800 disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            )}

            <div
              className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-xs ${
                mobileSection === 'orders' ? 'block' : 'hidden lg:block'
              }`}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <ChefHat className="h-4 w-4 text-blue-700" />
                  <h2 className="text-sm font-bold text-slate-900">Pedidos de Mesa {table.code}</h2>
                </div>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {orders.length}
                </span>
              </div>

              {orders.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Aún no enviaste pedidos desde esta mesa.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {orders.map((ord) => {
                    const meta = ORDER_STATUS_META[ord.status] || ORDER_STATUS_META.Received;
                    return (
                      <div
                        key={ord.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            Pedido #{ord.id}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.bgClass} ${meta.textClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <ul className="mt-2 space-y-1 text-xs text-slate-700">
                          {ord.itemsJson.map((it) => (
                            <li key={it.id} className="flex justify-between gap-2">
                              <span>
                                {it.quantity}× {it.productName}
                              </span>
                              <span className="font-mono tabular-nums text-slate-600">
                                {formatARS(it.lineTotalCents)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-2 flex items-center justify-between border-t border-slate-200/70 pt-2 text-xs font-bold text-slate-900">
                          <span>Total</span>
                          <span className="font-mono tabular-nums">
                            {formatARS(ord.totalCents)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <CustomerSplitBillSection
                splitMode={splitMode}
                onChangeSplitMode={setSplitMode}
                splitBaseCents={splitBaseCents}
                activeTableOrdersTotalCents={activeTableOrdersTotalCents}
                cartTotalCents={cartTotalCents}
                includeCartInSplit={includeCartInSplit}
                onChangeIncludeCartInSplit={setIncludeCartInSplit}
                splitPeopleCount={splitPeopleCount}
                onChangeSplitPeopleCount={setSplitPeopleCount}
                splitTipPercent={splitTipPercent}
                onChangeSplitTipPercent={setSplitTipPercent}
                splitPerPersonCents={splitPerPersonCents}
                splitTotalCents={splitTotalCents}
                splitTipCents={splitTipCents}
                allowQrSelfCheckout={allowQrSelfCheckout}
                hasMercadoPago={hasMercadoPago}
                remainingUnpaidCents={remainingUnpaidCents}
                qrCheckoutBusy={qrCheckoutBusy}
                onCreateQrCheckout={(mode) => void handleCreateQrCheckout(mode)}
                allowTableRequests={allowTableRequests}
                billRequestedPending={billRequestedPending}
                requestBusy={requestBusy}
                onTableRequest={(type, note) => void handleTableRequest(type, note)}
                aggregatedSplitItems={aggregatedSplitItems}
                selectedSplitQtyMap={selectedSplitQtyMap}
                onChangeSelectedSplitQty={(key, nextQty) =>
                  setSelectedSplitQtyMap((prev) => ({ ...prev, [key]: nextQty }))
                }
                itemizedSubtotalCents={itemizedSubtotalCents}
                itemizedTipCents={itemizedTipCents}
                itemizedTotalCents={itemizedTotalCents}
              />

              <CustomerCheckoutSection
                tenant={tenant}
                activeTableOrdersTotalCents={activeTableOrdersTotalCents}
                isSessionFullyPaid={isSessionFullyPaid}
                remainingUnpaidCents={remainingUnpaidCents}
                allowQrSelfCheckout={allowQrSelfCheckout}
                hasMercadoPago={hasMercadoPago}
                hasTransferAlias={hasTransferAlias}
                mercadoPagoSafeUrl={mercadoPagoSafeUrl}
                splitTipPercent={splitTipPercent}
                qrCheckoutBusy={qrCheckoutBusy}
                activePaymentIntent={activePaymentIntent}
                qrPayments={qrPayments}
                copiedPaymentKey={copiedPaymentKey}
                allowTableRequests={allowTableRequests}
                billRequestedPending={billRequestedPending}
                requestBusy={requestBusy}
                safeExternalUrl={safeExternalUrl}
                onCreateQrCheckout={(mode) => void handleCreateQrCheckout(mode)}
                onCopyPaymentField={handleCopyPaymentField}
                onTableRequest={(type, note) => void handleTableRequest(type, note)}
              />

              {allowGuestFeedback && tenant.feedbackPromptEnabled !== false && (
                <CustomerFeedbackSurvey
                  tenant={tenant}
                  guestFeedback={guestFeedback}
                  fbSelectedRating={fbSelectedRating}
                  fbComment={fbComment}
                  fbGuestName={fbGuestName}
                  fbBusy={fbBusy}
                  fbMapsUrl={fbMapsUrl}
                  fbCommentSaved={fbCommentSaved}
                  safeExternalUrl={safeExternalUrl}
                  onSubmitFeedback={(ratingValue, overrideComment, overrideName) =>
                    void handleSubmitQuickFeedback(ratingValue, overrideComment, overrideName)
                  }
                  onChangeGuestName={setFbGuestName}
                  onChangeComment={(val) => {
                    setFbComment(val);
                    setFbCommentSaved(false);
                  }}
                />
              )}
            </div>
          </aside>
        </div>
      </div>

      {cartCount > 0 && !cartDrawerOpen && (
        <div className="fixed bottom-4 left-4 right-4 z-30 mx-auto max-w-md lg:left-auto lg:right-6 lg:w-80">
          <button
            type="button"
            onClick={() => setCartDrawerOpen(true)}
            className="flex min-h-[50px] w-full items-center justify-between rounded-2xl bg-[#061B36] px-5 py-3 text-sm font-bold text-white shadow-xl hover:bg-slate-800 transition-colors"
          >
            <span className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-sky-400" />
              Ver Carrito ({cartCount})
            </span>
            <span className="font-mono tabular-nums">{formatARS(cartTotalCents)}</span>
          </button>
        </div>
      )}

      {detailProduct && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#061B36]/60 sm:items-center sm:p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-t-3xl border border-[#DCE5F0] bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">{detailProduct.name}</h3>
                <p className="mt-0.5 font-mono text-sm font-bold text-blue-800 tabular-nums">
                  {formatARS(detailUnitPriceCents)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailProduct.description && (
              <p className="mt-3 text-sm text-slate-600">{detailProduct.description}</p>
            )}

            {detailProduct.ingredientsJson.length > 0 && (
              <p className="mt-3 text-xs text-slate-500">
                <strong>Ingredientes:</strong> {detailProduct.ingredientsJson.join(', ')}
              </p>
            )}

            {detailProduct.allergensJson.length > 0 && (
              <p className="mt-1.5 text-xs font-medium text-amber-800">
                <strong>Alérgenos declarados:</strong> {detailProduct.allergensJson.join(', ')}
              </p>
            )}

            {detailProduct.variantsJson.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Tamaño / Variante
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {detailProduct.variantsJson.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                        selectedVariantId === v.id
                          ? 'border-blue-700 bg-sky-50 text-blue-800'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      {v.name}
                      {v.priceDeltaCents !== 0
                        ? ` (${v.priceDeltaCents > 0 ? '+' : ''}${formatARS(v.priceDeltaCents)})`
                        : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {detailProduct.modifierGroupsJson.map((grp) => (
              <div key={grp.id} className="mt-4">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  {grp.name}{' '}
                  <span className="font-medium normal-case text-slate-400">
                    ({grp.required ? 'Obligatorio' : 'Opcional'})
                  </span>
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {grp.options.map((opt) => {
                    const isSelected = selectedModIds.includes(opt.id);
                    const toggleOption = () => {
                      if (grp.required) {
                        const groupIds = new Set(grp.options.map((o) => o.id));
                        setSelectedModIds((prev) => [
                          ...prev.filter((id) => !groupIds.has(id)),
                          opt.id,
                        ]);
                      } else {
                        setSelectedModIds((prev) =>
                          prev.includes(opt.id)
                            ? prev.filter((id) => id !== opt.id)
                            : [...prev, opt.id],
                        );
                      }
                    };
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={toggleOption}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                          isSelected
                            ? 'border-blue-700 bg-sky-50 text-blue-800'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {opt.name}
                        {opt.priceDeltaCents > 0 ? ` (+${formatARS(opt.priceDeltaCents)})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {detailProduct.isCombo &&
              (detailProduct.comboGroupsJson || []).map((grp) => {
                const picked = selectedComboIds[grp.id] || [];
                const maxSel = Math.max(1, grp.maxSelect || 1);
                return (
                  <div key={grp.id} className="mt-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-amber-800">
                      {grp.name}{' '}
                      <span className="font-medium normal-case text-slate-500">
                        ({grp.required ? 'Obligatorio' : 'Opcional'} · Máx. {maxSel})
                      </span>
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {grp.options.map((opt) => {
                        const isSelected = picked.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setSelectedComboIds((prev) => {
                                const curr = prev[grp.id] || [];
                                if (maxSel <= 1) {
                                  return { ...prev, [grp.id]: curr.includes(opt.id) && !grp.required ? [] : [opt.id] };
                                }
                                if (curr.includes(opt.id)) {
                                  return { ...prev, [grp.id]: curr.filter((x) => x !== opt.id) };
                                }
                                return {
                                  ...prev,
                                  [grp.id]: curr.length >= maxSel ? [...curr.slice(1), opt.id] : [...curr, opt.id],
                                };
                              });
                            }}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                              isSelected
                                ? 'border-amber-700 bg-amber-50 text-amber-900'
                                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {opt.productName}
                            {opt.extraPriceCents > 0 ? ` (+${formatARS(opt.extraPriceCents)})` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

            <label className="mt-4 block text-xs font-semibold text-slate-700">
              Notas para cocina (opcional)
              <input
                type="text"
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
                placeholder="Ej: Sin sal, punto jugoso..."
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </label>

            <div className="mt-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-1">
                <button
                  type="button"
                  onClick={() => setItemQty((q) => Math.max(1, q - 1))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-7 text-center font-mono text-sm font-bold tabular-nums">
                  {itemQty}
                </span>
                <button
                  type="button"
                  onClick={() => setItemQty((q) => Math.min(20, q + 1))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={addConfiguredToCart}
                className="flex-1 min-h-[44px] rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Agregar · {formatARS(detailUnitPriceCents * itemQty)}
              </button>
            </div>
          </div>
        </div>
      )}

      {cartDrawerOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                Tu Pedido · Mesa {table.code}
              </h3>
              <button
                type="button"
                onClick={() => setCartDrawerOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {cart.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">Tu carrito está vacío.</p>
            ) : (
              <>
                <div className="mt-4 space-y-3">
                  {cart.map((line) => (
                    <div
                      key={line.key}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {line.product.name}
                        </p>
                        {line.variantName && (
                          <p className="text-xs text-slate-500">{line.variantName}</p>
                        )}
                        {line.modifiersSummary.length > 0 && (
                          <p className="text-xs text-blue-800">
                            + {line.modifiersSummary.join(', ')}
                          </p>
                        )}
                        {line.comboSummary && line.comboSummary.length > 0 && (
                          <p className="text-xs font-medium text-amber-800">
                            Combo: {line.comboSummary.join(' · ')}
                          </p>
                        )}
                        {line.notes && (
                          <p className="text-xs italic text-slate-500">“{line.notes}”</p>
                        )}
                        <p className="mt-0.5 font-mono text-xs font-semibold text-blue-800 tabular-nums">
                          {formatARS(line.unitPriceCents * line.quantity)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateCartQuantity(line.key, -1)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQuantity(line.key, 1)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <label className="mt-4 block text-xs font-semibold text-slate-700">
                  Observaciones generales del pedido
                  <input
                    type="text"
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="Ej: Traer los platos juntos..."
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </label>

                {flashPreview.totalFlashDiscountCents > 0 && (
                  <div className="mt-3 flex items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-orange-800">
                    <span className="inline-flex items-center gap-1.5 truncate pr-2">
                      <Zap className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                      <span className="truncate">
                        Flash ({flashPreview.appliedTitles.join(' + ')})
                      </span>
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      -{formatARS(flashPreview.totalFlashDiscountCents)}
                    </span>
                  </div>
                )}

                {allowPromotions && (
                  <>
                    <label className="mt-3 block text-xs font-semibold text-slate-700">
                      Código promocional / cupón (opcional)
                      <input
                        type="text"
                        value={promoCodeInput}
                        onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                        placeholder="Ej: HAPPY20"
                        className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                    </label>

                    {promoPreview.discountCents > 0 && promoPreview.matchedPromo && (
                      <div className="mt-3 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
                        <span>Promo aplicada: {promoPreview.matchedPromo.name}</span>
                        <span className="font-mono tabular-nums">
                          -{formatARS(promoPreview.discountCents)}
                        </span>
                      </div>
                    )}
                  </>
                )}

                <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4 text-base font-extrabold text-slate-900">
                  <span>Total estimado</span>
                  <span className="font-mono tabular-nums">
                    {formatARS(
                      Math.max(
                        0,
                        cartTotalCents -
                          flashPreview.totalFlashDiscountCents -
                          (allowPromotions ? promoPreview.discountCents : 0),
                      ),
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={submittingOrder}
                  onClick={() => void handlePlaceOrder()}
                  className="mt-4 min-h-[46px] w-full rounded-xl bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {submittingOrder ? 'Enviando a cocina...' : 'Confirmar y Enviar Pedido'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <DinerAuthModal
        isOpen={dinerAuthOpen}
        onClose={() => {
          setDinerAuthOpen(false);
          setDinerAuthHint(null);
        }}
        googleEnabled={dinerGoogleEnabled}
        authBusy={dinerAuthBusy}
        authError={dinerAuthError}
        contextHint={dinerAuthHint}
        onClearError={clearDinerAuthError}
        onLogin={dinerLogin}
        onRegister={dinerRegister}
        onLoginWithGoogle={dinerLoginWithGoogle}
      />

      <DinerQrScannerModal
        isOpen={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        dinerUser={dinerUser}
        onOpenAuth={() => {
          setDinerAuthHint('Iniciá sesión para escanear códigos QR desde tu cuenta SIBERICA.');
          setDinerAuthOpen(true);
        }}
        onResolveQr={resolveQrToken}
        onNavigateToQr={(resolved) => setActiveToken(resolved.qrToken)}
      />
    </div>
  );
}
