import {
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  Minus,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Store,
  Tag,
  Trash2,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { SibericaLogoMark } from './SibericaLogo.tsx';
import {
  formatARS,
  type Branch,
  type Category,
  type FlashOfferRecord,
  type Order,
  type Product,
  type PromotionRecord,
  type Tenant,
} from '../types.ts';
import { InlineErrorAlert } from './ErrorReporterProvider.tsx';
import {
  computeClientFlashUnitPricing,
  evaluateClientCartFlashOffers,
  formatClientFlashBadge,
  formatFlashCountdown,
  getBestProductFlashOffer,
  getClientRemainingFlashUnits,
  isClientFlashOfferLive,
} from '../utils/flashOffersClient.ts';
import { getActiveAutoPromotions, previewPromotionDiscount } from '../utils/promotionsClient.ts';

interface StorefrontResponse {
  tenant: Tenant;
  branches: Branch[];
  categories: Category[];
  products: Product[];
  promotions: PromotionRecord[];
  flashOffers?: FlashOfferRecord[];
}

interface CartItem {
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

const STATUS_STEPS: Array<{ key: Order['status']; label: string; desc: string }> = [
  { key: 'Received', label: 'Recibido', desc: 'El local recibió tu pedido.' },
  { key: 'Accepted', label: 'Confirmado', desc: 'Cocina confirmó la comanda.' },
  { key: 'InPreparation', label: 'En preparación', desc: 'Estamos cocinando tu pedido.' },
  { key: 'Ready', label: 'Listo para despacho', desc: 'Listo para entrega / retiro.' },
  { key: 'Delivered', label: 'Entregado', desc: '¡Que lo disfrutes!' },
];

export function PublicDeliveryStoreApp({ slug }: { slug: string }) {
  const [store, setStore] = useState<StorefrontResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeCatId, setActiveCatId] = useState<number | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Order Mode & Cart
  const [mode, setMode] = useState<'delivery' | 'pickup'>('delivery');
  const [selectedBranchId, setSelectedBranchId] = useState<number>(0);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [selectedModIds, setSelectedModIds] = useState<string[]>([]);
  const [selectedComboIds, setSelectedComboIds] = useState<Record<string, string[]>>({});
  const [itemNotes, setItemNotes] = useState('');

  // Checkout fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [address, setAddress] = useState('');
  const [selectedZoneId, setSelectedZoneId] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash_on_delivery' | 'transfer' | 'mercadopago'>('cash_on_delivery');
  const [orderNotes, setOrderNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Tracking view
  const [trackingCode, setTrackingCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('track') || '').trim().toUpperCase();
  });
  const [trackedOrder, setTrackedOrder] = useState<Order | null>(null);
  const [trackSearchInput, setTrackSearchInput] = useState('');
  const [copiedTracking, setCopiedTracking] = useState(false);
  const [flashNowMs, setFlashNowMs] = useState(() => Date.now());

  const cleanSlug = slug.trim().toLowerCase();

  const loadStore = useCallback(async () => {
    if (!cleanSlug) {
      setErrorMsg('Indicá una tienda válida (ej: /pedir/la-trattoria).');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/public/store/${encodeURIComponent(cleanSlug)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar la tienda online.');
      const parsed = data as StorefrontResponse;
      setStore(parsed);
      if (parsed.branches.length > 0) {
        setSelectedBranchId((prev) =>
          parsed.branches.some((b) => b.id === prev) ? prev : parsed.branches[0].id,
        );
      }
      if (!parsed.tenant.deliveryEnabled && parsed.tenant.pickupEnabled) {
        setMode('pickup');
      }
      if (parsed.tenant.deliveryZonesJson?.length && !selectedZoneId) {
        setSelectedZoneId(parsed.tenant.deliveryZonesJson[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error cargando tienda.');
    } finally {
      setLoading(false);
    }
  }, [cleanSlug, selectedZoneId]);

  const fetchTrackedOrder = useCallback(async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    try {
      const res = await fetch(`/api/public/store/track/${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Código de seguimiento no encontrado.');
      setTrackedOrder(data.order);
      setTrackingCode(clean);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se encontró el pedido.');
    }
  }, []);

  useEffect(() => {
    void loadStore();
  }, [loadStore]);

  useEffect(() => {
    if (!trackingCode) return;
    void fetchTrackedOrder(trackingCode);
    const timer = setInterval(() => {
      void fetchTrackedOrder(trackingCode);
    }, 10_000);
    return () => clearInterval(timer);
  }, [trackingCode, fetchTrackedOrder]);

  const hasPendingFlashOffers = useMemo(
    () =>
      (store?.flashOffers || []).some((o) => o.isActive && Date.parse(o.endsAt) > Date.now()),
    [store?.flashOffers],
  );

  useEffect(() => {
    if (!hasPendingFlashOffers) return;
    setFlashNowMs(Date.now());
    const timer = window.setInterval(() => {
      setFlashNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasPendingFlashOffers]);

  const liveFlashOffers = useMemo(
    () =>
      (store?.flashOffers || []).filter((o) =>
        isClientFlashOfferLive(o, {
          channel: 'delivery',
          branchId: selectedBranchId || null,
          nowMs: flashNowMs,
        }),
      ),
    [store?.flashOffers, selectedBranchId, flashNowMs],
  );

  const filteredProducts = useMemo(() => {
    if (!store) return [];
    const term = searchTerm.trim().toLowerCase();
    return store.products.filter((p) => {
      if (activeCatId !== 'all' && p.categoryId !== activeCatId) return false;
      if (term && !p.name.toLowerCase().includes(term) && !p.description.toLowerCase().includes(term)) {
        return false;
      }
      return true;
    });
  }, [store, activeCatId, searchTerm]);

  const openCustomize = (product: Product) => {
    const hasVariants = (product.variantsJson || []).length > 0;
    const hasModifiers = (product.modifierGroupsJson || []).length > 0;
    const hasCombos = Boolean(product.isCombo && (product.comboGroupsJson || []).length > 0);
    if (!hasVariants && !hasModifiers && !hasCombos) {
      addToCart(product, undefined, undefined, [], [], [], [], product.priceCents, '');
      return;
    }
    setCustomizingProduct(product);
    setSelectedVariantId(hasVariants ? product.variantsJson[0].id : '');
    setSelectedModIds([]);
    const defaults: Record<string, string[]> = {};
    for (const grp of product.comboGroupsJson || []) {
      defaults[grp.id] = grp.required && grp.options[0] ? [grp.options[0].id] : [];
    }
    setSelectedComboIds(defaults);
    setItemNotes('');
  };

  const addToCart = (
    product: Product,
    variantId: string | undefined,
    variantName: string | undefined,
    modIds: string[],
    modsSummary: string[],
    comboIds: string[],
    comboSummary: string[],
    unitPriceCents: number,
    notes: string,
  ) => {
    const key = `${product.id}:${variantId || ''}:${modIds.slice().sort().join(',')}:${comboIds.slice().sort().join(',')}:${notes.trim()}`;
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          key,
          product,
          variantId,
          variantName,
          modifierOptionIds: modIds,
          modifiersSummary: modsSummary,
          comboOptionIds: comboIds,
          comboSummary,
          unitPriceCents,
          quantity: 1,
          notes,
        },
      ];
    });
  };

  const confirmCustomProduct = () => {
    if (!customizingProduct) return;
    let unitCents = customizingProduct.priceCents;
    let variantName: string | undefined;
    if (selectedVariantId) {
      const v = customizingProduct.variantsJson.find((x) => x.id === selectedVariantId);
      if (v) {
        unitCents += v.priceDeltaCents;
        variantName = v.name;
      }
    }
    const modsSummary: string[] = [];
    for (const grp of customizingProduct.modifierGroupsJson || []) {
      for (const opt of grp.options || []) {
        if (selectedModIds.includes(opt.id)) {
          unitCents += opt.priceDeltaCents;
          modsSummary.push(opt.name);
        }
      }
    }
    const comboIds: string[] = [];
    const comboSummary: string[] = [];
    for (const grp of customizingProduct.comboGroupsJson || []) {
      const picked = selectedComboIds[grp.id] || [];
      for (const opt of grp.options || []) {
        if (picked.includes(opt.id)) {
          unitCents += Math.max(0, opt.extraPriceCents || 0);
          comboIds.push(opt.id);
          comboSummary.push(`${grp.name}: ${opt.productName}`);
        }
      }
    }
    addToCart(
      customizingProduct,
      selectedVariantId || undefined,
      variantName,
      selectedModIds,
      modsSummary,
      comboIds,
      comboSummary,
      Math.max(0, unitCents),
      itemNotes.trim(),
    );
    setCustomizingProduct(null);
  };

  const subtotalCents = useMemo(
    () => cart.reduce((acc, item) => acc + item.unitPriceCents * item.quantity, 0),
    [cart],
  );

  const selectedZone = useMemo(
    () => store?.tenant.deliveryZonesJson?.find((z) => z.id === selectedZoneId) || null,
    [store, selectedZoneId],
  );

  const computedDeliveryFeeCents = useMemo(() => {
    if (!store || mode !== 'delivery') return 0;
    const baseFee = selectedZone
      ? selectedZone.feePesos * 100
      : store.tenant.deliveryFeeCents || 0;
    const freeAbove = store.tenant.freeDeliveryAboveCents || 0;
    if (freeAbove > 0 && subtotalCents >= freeAbove) return 0;
    return baseFee;
  }, [store, mode, selectedZone, subtotalCents]);

  const flashPreview = useMemo(
    () =>
      evaluateClientCartFlashOffers({
        flashOffers: liveFlashOffers,
        items: cart.map((c) => ({
          productId: c.product.id,
          unitPriceCents: c.unitPriceCents,
          quantity: c.quantity,
        })),
        channel: 'delivery',
        branchId: selectedBranchId || null,
        nowMs: flashNowMs,
      }),
    [liveFlashOffers, cart, selectedBranchId, flashNowMs],
  );

  const previewDiscountCents = useMemo(() => {
    if (!store || subtotalCents <= 0) return 0;
    const afterFlash = Math.max(0, subtotalCents - flashPreview.totalFlashDiscountCents);
    return previewPromotionDiscount({
      promotions: store.promotions,
      channel: 'delivery',
      subtotalCents: afterFlash,
      deliveryFeeCents: computedDeliveryFeeCents,
      items: cart.map((c) => ({ unitPriceCents: c.unitPriceCents, quantity: c.quantity })),
      promoCode,
    }).discountCents;
  }, [store, subtotalCents, flashPreview.totalFlashDiscountCents, computedDeliveryFeeCents, cart, promoCode]);

  const estimatedTotalCents = Math.max(
    0,
    subtotalCents - flashPreview.totalFlashDiscountCents - previewDiscountCents + computedDeliveryFeeCents,
  );

  const handleSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!store || cart.length === 0) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/public/store/${encodeURIComponent(cleanSlug)}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          branchId: selectedBranchId || undefined,
          customerName,
          customerPhone,
          customerEmail,
          address,
          zoneId: selectedZoneId || undefined,
          promoCode: promoCode.trim() || undefined,
          items: cart.map((c) => ({
            productId: c.product.id,
            quantity: c.quantity,
            variantId: c.variantId,
            modifierOptionIds: c.modifierOptionIds,
            comboOptionIds: c.comboOptionIds,
            notes: c.notes,
          })),
          notes: orderNotes,
          paymentMethod,
          idempotencyKey: `web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar tu pedido.');
      setCart([]);
      setCartOpen(false);
      setTrackedOrder(data.order);
      setTrackingCode(data.trackingCode);
      window.history.replaceState({}, '', `?track=${encodeURIComponent(data.trackingCode)}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error confirmando pedido.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Cargando carta de delivery y retiro...
      </div>
    );
  }

  if (!store) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <h1 className="text-lg font-extrabold text-slate-900">Tienda Online no disponible</h1>
          {errorMsg && <InlineErrorAlert message={errorMsg} onClear={() => setErrorMsg(null)} />}
          <a
            href="/"
            className="inline-flex min-h-[40px] items-center rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Volver al portal
          </a>
        </div>
      </div>
    );
  }

  const totalUnits = cart.reduce((acc, i) => acc + i.quantity, 0);
  const autoPromos = getActiveAutoPromotions(store.promotions, 'delivery');

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] pb-24">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#061B36] text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <SibericaLogoMark size={34} />
              <h1 className="truncate font-display text-lg font-extrabold text-white">
                {store.tenant.name}
              </h1>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Pedido directo sin comisiones de apps · {store.tenant.city}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
          >
            <ShoppingBag className="h-4 w-4" />
            <span>Pedido ({totalUnits})</span>
            {subtotalCents > 0 && (
              <span className="font-mono tabular-nums">· {formatARS(estimatedTotalCents)}</span>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">
        {errorMsg && <InlineErrorAlert message={errorMsg} onClear={() => setErrorMsg(null)} />}

        {/* TRACKING DE PEDIDO ACTIVO O CONSULTA POR CÓDIGO */}
        {trackedOrder ? (
          <section className="rounded-2xl border border-sky-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-blue-700">
                  Seguimiento en vivo · Pedido #{trackedOrder.id}
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="font-mono text-lg font-extrabold text-slate-900">
                    {trackedOrder.trackingCode || trackingCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `${window.location.origin}/pedir/${cleanSlug}?track=${encodeURIComponent(trackingCode)}`,
                      );
                      setCopiedTracking(true);
                      setTimeout(() => setCopiedTracking(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedTracking ? 'Copiado' : 'Copiar link'}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void fetchTrackedOrder(trackingCode)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Actualizar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTrackedOrder(null);
                    setTrackingCode('');
                    window.history.replaceState({}, '', `/pedir/${cleanSlug}`);
                  }}
                  className="inline-flex min-h-[36px] items-center rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white"
                >
                  Hacer otro pedido
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              {STATUS_STEPS.map((st, idx) => {
                const currentIdx = STATUS_STEPS.findIndex((s) => s.key === trackedOrder.status);
                const done = currentIdx >= idx;
                return (
                  <div
                    key={st.key}
                    className={`rounded-xl border p-3 text-xs ${
                      done
                        ? 'border-blue-600 bg-sky-50 text-blue-950'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 ${done ? 'text-blue-700' : 'text-slate-300'}`}
                      />
                      {st.label}
                    </div>
                    <p className="mt-1 text-[11px] opacity-85">{st.desc}</p>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <span>
                Entrega: <strong>{trackedOrder.deliveryAddress}</strong>
              </span>
              <span className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                Total: {formatARS(trackedOrder.totalCents)}
              </span>
            </div>
          </section>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (trackSearchInput.trim()) void fetchTrackedOrder(trackSearchInput);
            }}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5"
          >
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Package className="h-4 w-4 text-blue-700" />
              <span>¿Ya hiciste un pedido? Seguí el estado en vivo con tu código:</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={trackSearchInput}
                onChange={(e) => setTrackSearchInput(e.target.value.toUpperCase())}
                placeholder="TRK-XXXXXXXX"
                className="w-36 rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
              />
              <button
                type="submit"
                className="min-h-[34px] rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Seguir pedido
              </button>
            </div>
          </form>
        )}

        {/* SELECTOR DELIVERY / RETIRO + PROMOCIONES */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-7 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
            {store.tenant.deliveryEnabled && (
              <button
                type="button"
                onClick={() => setMode('delivery')}
                className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold transition-colors ${
                  mode === 'delivery'
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Truck className="h-4 w-4" />
                Delivery ({selectedZone?.etaMinutes || store.tenant.deliveryEtaMinutes || 40} min)
              </button>
            )}
            {store.tenant.pickupEnabled && (
              <button
                type="button"
                onClick={() => setMode('pickup')}
                className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold transition-colors ${
                  mode === 'pickup'
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Store className="h-4 w-4" />
                Retiro en Local ($0 envío)
              </button>
            )}
          </div>

          <div className="md:col-span-5 flex flex-col justify-center rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            {mode === 'delivery' ? (
              <div className="space-y-1">
                <p className="font-semibold text-slate-900">
                  Envío base: {formatARS(store.tenant.deliveryFeeCents || 0)}
                  {(store.tenant.freeDeliveryAboveCents || 0) > 0 &&
                    ` · Gratis superando ${formatARS(store.tenant.freeDeliveryAboveCents || 0)}`}
                </p>
                {(store.tenant.deliveryMinOrderCents || 0) > 0 && (
                  <p>Pedido mínimo: {formatARS(store.tenant.deliveryMinOrderCents || 0)}</p>
                )}
              </div>
            ) : (
              <p className="font-semibold text-slate-900">
                Retirás por mostrador sin costo de envío. Te avisamos por WhatsApp cuando esté listo.
              </p>
            )}
          </div>
        </div>

        {liveFlashOffers.length > 0 && (
          <div className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 px-4 py-3 text-xs text-slate-900 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-orange-800">
                <Zap className="h-4 w-4 text-orange-600" />
                Ofertas Flash ahora ({liveFlashOffers.length})
              </span>
              <span className="font-semibold text-amber-900">
                Descuento automático por tiempo limitado
              </span>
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

        {autoPromos.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <Tag className="h-4 w-4 text-amber-700" />
            <span className="font-bold">Promos activas hoy:</span>
            {autoPromos.map((p) => (
              <span key={p.id} className="rounded-lg bg-white px-2.5 py-1 font-semibold text-amber-900 border border-amber-200">
                {p.name}
              </span>
            ))}
          </div>
        )}

        {/* SEARCH + CATEGORIES */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setActiveCatId('all')}
              className={`min-h-[36px] rounded-xl px-3.5 text-xs font-semibold ${
                activeCatId === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Toda la carta
            </button>
            {store.categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveCatId(c.id)}
                className={`min-h-[36px] rounded-xl px-3.5 text-xs font-semibold ${
                  activeCatId === c.id
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar plato o bebida..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900"
            />
          </div>
        </div>

        {/* PRODUCT GRID */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredProducts.map((p) => {
            const matchedFlash = getBestProductFlashOffer(
              liveFlashOffers,
              p.id,
              p.priceCents,
              'delivery',
              selectedBranchId || null,
              flashNowMs,
            );
            const flashUnitCents = matchedFlash
              ? computeClientFlashUnitPricing(matchedFlash, p.priceCents).flashUnitPriceCents
              : null;
            const flashRem = matchedFlash ? getClientRemainingFlashUnits(matchedFlash) : null;
            return (
              <div
                key={p.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 transition-all hover:shadow-[0_6px_18px_-6px_rgba(15,23,42,0.08)] ${
                  matchedFlash
                    ? 'border-amber-300 hover:border-amber-400'
                    : 'border-slate-200/90 hover:border-blue-700/40'
                }`}
              >
                <div className="flex gap-3">
                  {p.imageUrl && (
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      className="h-20 w-20 shrink-0 rounded-xl object-cover border border-slate-100"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="font-display text-sm font-extrabold text-slate-900">{p.name}</h2>
                      {p.isCombo && (
                        <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                          Combo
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
                    {p.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-slate-600">{p.description}</p>
                    )}
                    <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Clock className="h-3 w-3" />
                      {p.prepMinutes} min
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  {flashUnitCents !== null ? (
                    <div className="tabular-nums">
                      <p className="font-mono text-[11px] text-slate-400 line-through">
                        {formatARS(p.priceCents)}
                      </p>
                      <p className="font-mono text-base font-extrabold text-orange-700">
                        {formatARS(flashUnitCents)}
                      </p>
                    </div>
                  ) : (
                    <span className="font-mono text-base font-extrabold text-slate-900 tabular-nums">
                      {formatARS(p.priceCents)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => openCustomize(p)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {/* MODAL DE VARIANTES / ADICIONALES */}
      {customizingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">{customizingProduct.name}</h3>
                <p className="text-xs text-slate-500">
                  Base: <span className="font-mono">{formatARS(customizingProduct.priceCents)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingProduct(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {customizingProduct.variantsJson?.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-slate-700">Tamaño / Variante</p>
                <div className="grid grid-cols-1 gap-1.5">
                  {customizingProduct.variantsJson.map((v) => (
                    <label
                      key={v.id}
                      className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                        selectedVariantId === v.id
                          ? 'border-blue-700 bg-sky-50 font-semibold text-blue-950'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="variant"
                          checked={selectedVariantId === v.id}
                          onChange={() => setSelectedVariantId(v.id)}
                          className="accent-blue-700"
                        />
                        {v.name}
                      </span>
                      <span className="font-mono tabular-nums">
                        {v.priceDeltaCents >= 0 ? `+${formatARS(v.priceDeltaCents)}` : formatARS(v.priceDeltaCents)}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {(customizingProduct.modifierGroupsJson || []).map((grp) => (
              <div key={grp.id} className="space-y-1.5">
                <p className="text-xs font-bold text-slate-700">{grp.name}</p>
                <div className="space-y-1.5">
                  {grp.options.map((opt) => {
                    const checked = selectedModIds.includes(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedModIds((prev) =>
                                e.target.checked ? [...prev, opt.id] : prev.filter((id) => id !== opt.id),
                              )
                            }
                            className="accent-blue-700"
                          />
                          {opt.name}
                        </span>
                        <span className="font-mono tabular-nums">+{formatARS(opt.priceDeltaCents)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}

            {customizingProduct.isCombo &&
              (customizingProduct.comboGroupsJson || []).map((grp) => {
                const picked = selectedComboIds[grp.id] || [];
                const maxSel = Math.max(1, grp.maxSelect || 1);
                return (
                  <div key={grp.id} className="space-y-1.5">
                    <p className="text-xs font-bold text-amber-800">
                      {grp.name} ({grp.required ? 'Obligatorio' : 'Opcional'} · Máx. {maxSel})
                    </p>
                    <div className="space-y-1.5">
                      {grp.options.map((opt) => {
                        const checked = picked.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setSelectedComboIds((prev) => {
                                const curr = prev[grp.id] || [];
                                if (maxSel <= 1) {
                                  return {
                                    ...prev,
                                    [grp.id]: curr.includes(opt.id) && !grp.required ? [] : [opt.id],
                                  };
                                }
                                if (curr.includes(opt.id)) {
                                  return { ...prev, [grp.id]: curr.filter((x) => x !== opt.id) };
                                }
                                return {
                                  ...prev,
                                  [grp.id]:
                                    curr.length >= maxSel ? [...curr.slice(1), opt.id] : [...curr, opt.id],
                                };
                              });
                            }}
                            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold ${
                              checked
                                ? 'border-amber-700 bg-amber-50 text-amber-950'
                                : 'border-slate-200 text-slate-700'
                            }`}
                          >
                            <span>{opt.productName}</span>
                            {opt.extraPriceCents > 0 && (
                              <span className="font-mono tabular-nums">
                                +{formatARS(opt.extraPriceCents)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

            <input
              type="text"
              value={itemNotes}
              onChange={(e) => setItemNotes(e.target.value)}
              placeholder="Aclaración para cocina (sin sal, sin cebolla...)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />

            <button
              type="button"
              onClick={confirmCustomProduct}
              className="min-h-[42px] w-full rounded-xl bg-blue-700 text-xs font-bold text-white hover:bg-blue-800"
            >
              Agregar al pedido
            </button>
          </div>
        </div>
      )}

      {/* DRAWER DE CARRITO & CHECKOUT */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50">
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-extrabold text-slate-900">
                Tu Pedido ({mode === 'delivery' ? 'Delivery' : 'Retiro en Local'})
              </h2>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitOrder(e)} className="flex flex-1 flex-col overflow-y-auto p-5 space-y-4">
              {cart.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
                  Tu carrito está vacío. Agregá platos de la carta para continuar.
                </p>
              ) : (
                <>
                  <div className="space-y-2.5">
                    {cart.map((item) => (
                      <div
                        key={item.key}
                        className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-900">{item.product.name}</p>
                          {(item.variantName || item.modifiersSummary.length > 0) && (
                            <p className="text-[11px] text-slate-500">
                              {[item.variantName, ...item.modifiersSummary].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          {item.comboSummary && item.comboSummary.length > 0 && (
                            <p className="text-[11px] font-medium text-amber-800">
                              Combo: {item.comboSummary.join(' · ')}
                            </p>
                          )}
                          <p className="mt-1 font-mono font-semibold text-blue-800 tabular-nums">
                            {formatARS(item.unitPriceCents * item.quantity)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev
                                  .map((x) =>
                                    x.key === item.key ? { ...x, quantity: x.quantity - 1 } : x,
                                  )
                                  .filter((x) => x.quantity > 0),
                              )
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-5 text-center font-mono font-bold">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((x) =>
                                  x.key === item.key ? { ...x, quantity: x.quantity + 1 } : x,
                                ),
                              )
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setCart((prev) => prev.filter((x) => x.key !== item.key))}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* CUPÓN PROMOCIONAL */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      placeholder="Código de cupón (opcional)"
                      className="flex-1 rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
                    />
                  </div>

                  {/* DATOS DE ENTREGA */}
                  <div className="space-y-3 border-t border-slate-100 pt-3">
                    {store.branches.length > 1 && (
                      <label className="block text-xs font-semibold text-slate-700">
                        Sucursal
                        <select
                          value={selectedBranchId}
                          onChange={(e) => setSelectedBranchId(Number(e.target.value))}
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                        >
                          {store.branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} — {b.address}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="block text-xs font-semibold text-slate-700">
                      Nombre completo *
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Ej: Sofía Gómez"
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block text-xs font-semibold text-slate-700">
                        WhatsApp / Teléfono *
                        <input
                          type="tel"
                          required
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="+54 9 11..."
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                        />
                      </label>
                      <label className="block text-xs font-semibold text-slate-700">
                        Email (para comprobante)
                        <input
                          type="email"
                          value={customerEmail}
                          onChange={(e) => setCustomerEmail(e.target.value)}
                          placeholder="sofia@mail.com"
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                        />
                      </label>
                    </div>

                    {mode === 'delivery' && (
                      <>
                        {(store.tenant.deliveryZonesJson || []).length > 0 && (
                          <label className="block text-xs font-semibold text-slate-700">
                            Zona de envío
                            <select
                              value={selectedZoneId}
                              onChange={(e) => setSelectedZoneId(e.target.value)}
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                            >
                              {store.tenant.deliveryZonesJson!.map((z) => (
                                <option key={z.id} value={z.id}>
                                  {z.name} — {formatARS(z.feePesos * 100)} ({z.etaMinutes} min)
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <label className="block text-xs font-semibold text-slate-700">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 text-blue-700" /> Dirección de entrega *
                          </span>
                          <input
                            type="text"
                            required
                            value={address}
                            onChange={(e) => setAddress(e.target.value)}
                            placeholder="Calle, altura, piso / depto y entre calles"
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                          />
                        </label>
                      </>
                    )}

                    <label className="block text-xs font-semibold text-slate-700">
                      Medio de pago al recibir / retirar
                      <select
                        value={paymentMethod}
                        onChange={(e) =>
                          setPaymentMethod(
                            e.target.value as 'cash_on_delivery' | 'transfer' | 'mercadopago',
                          )
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      >
                        <option value="cash_on_delivery">Efectivo al entregar</option>
                        <option value="transfer">Transferencia / Alias</option>
                        <option value="mercadopago">Mercado Pago</option>
                      </select>
                    </label>

                    <input
                      type="text"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Indicaciones (timbre no anda, cubiertos, cambio de...)"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>

                  {/* RESUMEN DE TOTALES */}
                  <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal platos</span>
                      <span className="font-mono tabular-nums">{formatARS(subtotalCents)}</span>
                    </div>
                    {flashPreview.totalFlashDiscountCents > 0 && (
                      <div className="flex justify-between font-semibold text-orange-700">
                        <span className="inline-flex items-center gap-1 truncate pr-2">
                          <Zap className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            Flash ({flashPreview.appliedTitles.join(' + ')})
                          </span>
                        </span>
                        <span className="font-mono tabular-nums shrink-0">
                          -{formatARS(flashPreview.totalFlashDiscountCents)}
                        </span>
                      </div>
                    )}
                    {previewDiscountCents > 0 && (
                      <div className="flex justify-between font-semibold text-emerald-700">
                        <span>Descuento promo</span>
                        <span className="font-mono tabular-nums">-{formatARS(previewDiscountCents)}</span>
                      </div>
                    )}
                    {mode === 'delivery' && (
                      <div className="flex justify-between text-slate-600">
                        <span>Envío</span>
                        <span className="font-mono tabular-nums">
                          {computedDeliveryFeeCents === 0
                            ? 'GRATIS'
                            : formatARS(computedDeliveryFeeCents)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-slate-900">
                      <span>Total a pagar</span>
                      <span className="font-mono tabular-nums">{formatARS(estimatedTotalCents)}</span>
                    </div>
                  </div>

                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Al confirmar tu pedido, tus datos se utilizan exclusivamente para coordinar la entrega según nuestra{' '}
                    <a
                      href="/privacidad"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-blue-700 underline"
                    >
                      Política de Privacidad
                    </a>{' '}
                    y{' '}
                    <a
                      href="/terminos"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-blue-700 underline"
                    >
                      Términos y Condiciones
                    </a>
                    .
                  </p>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[44px] w-full rounded-xl bg-blue-700 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    {submitting ? 'Confirmando pedido...' : `Confirmar Pedido (${formatARS(estimatedTotalCents)})`}
                  </button>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      <footer className="mx-auto mt-10 max-w-5xl border-t border-slate-200 px-4 pt-5 text-center text-xs text-slate-500 flex flex-wrap items-center justify-center gap-3">
        <span>{store.tenant.name} · Pedido directo sin comisiones</span>
        <span className="text-slate-300">·</span>
        <a href="/privacidad" className="font-semibold text-slate-600 hover:text-blue-700 hover:underline">
          Privacidad
        </a>
        <a href="/terminos" className="font-semibold text-slate-600 hover:text-blue-700 hover:underline">
          Términos
        </a>
      </footer>
    </div>
  );
}
