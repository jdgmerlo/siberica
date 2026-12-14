import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Mail,
  MessageCircle,
  MessageSquare,
  Plus,
  Send,
  ShoppingBag,
  StopCircle,
  Tag,
  Trash2,
  Truck,
  Zap,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ORDER_CHANNEL_LABELS,
  formatARS,
  type DeliveryZone,
  type FlashOfferDiscountType,
  type FlashOfferRecord,
  type MessageDeliveryRecord,
  type Order,
  type PlanFeatures,
  type PromotionRecord,
  type PromotionType,
  type Tenant,
} from '../types.ts';
import {
  formatClientFlashBadge,
  formatFlashCountdown,
  getClientRemainingFlashUnits,
  isClientFlashOfferLive,
} from '../utils/flashOffersClient.ts';
import {
  getClientArgentinaTimeParts,
  isClientPromotionActiveNow,
} from '../utils/promotionsClient.ts';
import { buildWhatsAppUrl } from '../utils/whatsappLink.ts';

interface AdminDeliveryCrmTabProps {
  tenant: Tenant;
  authToken: string;
  planFeatures: PlanFeatures;
  onRefreshWorkspace: () => Promise<void>;
  onUpgradeToPro?: () => void;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

interface FlashBranchOption {
  id: number;
  name: string;
  isOpenNow?: boolean;
}

interface FlashProductOption {
  id: number;
  name: string;
  priceCents: number;
  imageUrl?: string;
  isAvailable: boolean;
}

const PROMO_TYPE_LABELS: Record<PromotionType, string> = {
  percent_discount: '% Descuento',
  fixed_discount: '$ Monto fijo',
  happy_hour_2x1: 'Happy Hour 2x1',
  free_delivery: 'Envío Gratis',
};

const DAY_SHORT_LABELS: Record<number, string> = {
  0: 'Do',
  1: 'Lu',
  2: 'Ma',
  3: 'Mi',
  4: 'Ju',
  5: 'Vi',
  6: 'Sá',
};

const PROMO_CHANNEL_LABELS: Record<string, string> = {
  all: 'Salón + Tienda Online',
  dine_in: 'Solo Mesa QR / Salón',
  delivery: 'Solo Tienda Online',
};

export function AdminDeliveryCrmTab({
  tenant,
  authToken,
  planFeatures,
  onRefreshWorkspace,
  onUpgradeToPro,
  onFeedback,
  onError,
}: AdminDeliveryCrmTabProps) {
  const [subTab, setSubTab] = useState<'flash' | 'delivery' | 'promos' | 'messaging'>(
    planFeatures.flashOffers ? 'flash' : 'delivery',
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [promotions, setPromotions] = useState<PromotionRecord[]>([]);
  const [flashOffers, setFlashOffers] = useState<FlashOfferRecord[]>([]);
  const [flashBranches, setFlashBranches] = useState<FlashBranchOption[]>([]);
  const [flashProducts, setFlashProducts] = useState<FlashProductOption[]>([]);
  const [messageLogs, setMessageLogs] = useState<MessageDeliveryRecord[]>([]);
  const [deliveryOrders, setDeliveryOrders] = useState<Order[]>([]);

  // Flash Offer quick-launch form
  const [flashTitle, setFlashTitle] = useState('');
  const [flashDescription, setFlashDescription] = useState('');
  const [flashProductId, setFlashProductId] = useState<string>('');
  const [flashBranchId, setFlashBranchId] = useState<string>('');
  const [flashDiscountType, setFlashDiscountType] = useState<FlashOfferDiscountType>('percent');
  const [flashDiscountPercent, setFlashDiscountPercent] = useState('30');
  const [flashPricePesos, setFlashPricePesos] = useState('');
  const [flashDurationMinutes, setFlashDurationMinutes] = useState('120');
  const [flashTotalUnits, setFlashTotalUnits] = useState('15');
  const [flashChannel, setFlashChannel] = useState<'all' | 'dine_in' | 'delivery'>('all');

  // Delivery store form
  const [deliveryEnabled, setDeliveryEnabled] = useState(Boolean(tenant.deliveryEnabled));
  const [pickupEnabled, setPickupEnabled] = useState(tenant.pickupEnabled !== false);
  const [deliveryFeePesos, setDeliveryFeePesos] = useState(
    String(Math.round((tenant.deliveryFeeCents || 0) / 100)),
  );
  const [freeDeliveryAbovePesos, setFreeDeliveryAbovePesos] = useState(
    String(Math.round((tenant.freeDeliveryAboveCents || 0) / 100)),
  );
  const [deliveryMinOrderPesos, setDeliveryMinOrderPesos] = useState(
    String(Math.round((tenant.deliveryMinOrderCents || 0) / 100)),
  );
  const [deliveryEtaMinutes, setDeliveryEtaMinutes] = useState(
    String(tenant.deliveryEtaMinutes || 40),
  );
  const [zones, setZones] = useState<DeliveryZone[]>(tenant.deliveryZonesJson || []);
  const [newZoneName, setNewZoneName] = useState('');
  const [newZoneFee, setNewZoneFee] = useState('1500');
  const [newZoneEta, setNewZoneEta] = useState('35');

  // Promotions form
  const [promoName, setPromoName] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [promoType, setPromoType] = useState<PromotionType>('percent_discount');
  const [promoValue, setPromoValue] = useState('15');
  const [promoMinPesos, setPromoMinPesos] = useState('0');
  const [promoChannel, setPromoChannel] = useState<'all' | 'dine_in' | 'delivery'>('all');
  const [promoStartHour, setPromoStartHour] = useState('18');
  const [promoEndHour, setPromoEndHour] = useState('21');
  const [promoDays, setPromoDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);

  // Email test
  const [testRecipient, setTestRecipient] = useState('');
  const [testBody, setTestBody] = useState('Prueba de envío automático de email desde SIBERICA.');
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${authToken}`,
  };

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/crm-delivery?tenantId=${tenant.id}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar Tienda Online y Promociones.');
      setPromotions(data.promotions || []);
      setFlashOffers(data.flashOffers || []);
      setFlashBranches(data.branches || []);
      setFlashProducts(data.products || []);
      setMessageLogs(data.messageDeliveries || []);
      setDeliveryOrders(data.deliveryOrders || []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error cargando Tienda y Promociones.');
    } finally {
      setLoading(false);
    }
  }, [tenant.id, authToken, onError]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const storePublicUrl = `${window.location.origin}/pedir/${encodeURIComponent(tenant.slug)}`;

  const handleSaveDeliverySettings = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/delivery-settings', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: tenant.id,
          deliveryEnabled,
          pickupEnabled,
          deliveryFeePesos: Number(deliveryFeePesos) || 0,
          freeDeliveryAbovePesos: Number(freeDeliveryAbovePesos) || 0,
          deliveryMinOrderPesos: Number(deliveryMinOrderPesos) || 0,
          deliveryEtaMinutes: Number(deliveryEtaMinutes) || 40,
          deliveryZones: zones,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar configuración.');
      await onRefreshWorkspace();
      onFeedback('Configuración de Tienda Online Propia y zonas guardada.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando delivery.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePromo = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/promotions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: tenant.id,
          name: promoName,
          code: promoCode,
          type: promoType,
          value: Number(promoValue) || 0,
          minOrderPesos: Number(promoMinPesos) || 0,
          channel: promoChannel,
          startHour: promoStartHour.trim() !== '' ? Number(promoStartHour) : 0,
          endHour: promoEndHour.trim() !== '' ? Number(promoEndHour) : 23,
          daysOfWeek: promoDays,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo crear la promoción.');
      setPromoName('');
      setPromoCode('');
      await loadWorkspace();
      onFeedback('Promoción creada correctamente.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error creando promoción.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/messaging/test', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: tenant.id,
          channel: 'email',
          recipient: testRecipient,
          message: testBody,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar prueba.');
      await loadWorkspace();
      onFeedback(
        `Email de prueba registrado con estado "${data.result?.status}". Revisá la bitácora.`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error enviando email de prueba.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFlashOffer = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/flash-offers', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId: tenant.id,
          title: flashTitle,
          description: flashDescription,
          branchId: flashBranchId ? Number(flashBranchId) : null,
          productId: flashProductId ? Number(flashProductId) : null,
          discountType: flashDiscountType,
          discountPercent:
            flashDiscountType === 'percent' ? Number(flashDiscountPercent) || 25 : undefined,
          flashPricePesos:
            flashDiscountType === 'fixed_price' ? Number(flashPricePesos) || 0 : undefined,
          durationMinutes: Number(flashDurationMinutes) || 120,
          totalUnits: flashTotalUnits.trim() !== '' ? Number(flashTotalUnits) : null,
          channel: flashChannel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo lanzar la Oferta Flash.');
      setFlashTitle('');
      setFlashDescription('');
      setFlashPricePesos('');
      await loadWorkspace();
      onFeedback('Oferta Flash lanzada en vivo en SIBERICA Go, Carta QR y Tienda Online.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error lanzando Oferta Flash.');
    } finally {
      setSaving(false);
    }
  };

  const handleStopFlashOffer = async (offerId: number) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/flash-offers/${offerId}/stop`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ tenantId: tenant.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo detener la Oferta Flash.');
      await loadWorkspace();
      onFeedback('Oferta Flash detenida.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error deteniendo Oferta Flash.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFlashOffer = async (offerId: number) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/flash-offers/${offerId}?tenantId=${tenant.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo eliminar la Oferta Flash.');
      await loadWorkspace();
      onFeedback('Oferta Flash eliminada.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error eliminando Oferta Flash.');
    } finally {
      setSaving(false);
    }
  };

  const liveFlashCount = flashOffers.filter((fo) =>
    isClientFlashOfferLive(fo, { channel: 'all', nowMs }),
  ).length;
  const selectedFlashProduct = flashProducts.find((p) => String(p.id) === flashProductId);

  return (
    <div className="space-y-6">
      {/* SUB-TABS */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <button
          type="button"
          onClick={() => setSubTab('flash')}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition-colors ${
            subTab === 'flash'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Zap className="h-3.5 w-3.5 text-amber-500" />
          Ofertas Flash en Vivo ({liveFlashCount})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('delivery')}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition-colors ${
            subTab === 'delivery'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Truck className="h-3.5 w-3.5" />
          Tienda Online &amp; Delivery
        </button>
        <button
          type="button"
          onClick={() => setSubTab('promos')}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition-colors ${
            subTab === 'promos'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Tag className="h-3.5 w-3.5" />
          Promociones &amp; Cupones ({promotions.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('messaging')}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition-colors ${
            subTab === 'messaging'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Emails Automáticos &amp; WhatsApp Web ($0)
        </button>
      </div>

      {subTab === 'flash' && (
        <div className="space-y-6">
          {!planFeatures.flashOffers ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-6 space-y-3">
              <div className="flex items-center gap-2 text-amber-950">
                <Zap className="h-5 w-5 text-amber-600" />
                <h2 className="font-display text-base font-extrabold tracking-tight">
                  Ofertas Flash en Vivo (Planes Pro &amp; Enterprise)
                </h2>
              </div>
              <p className="text-xs leading-relaxed text-amber-900 max-w-2xl">
                Lanzá promociones relámpago con cuenta regresiva y cupo máximo de unidades para
                liquidar excedentes antes del cierre o llenar mesas en horarios flojos. Se publican
                al instante en SIBERICA Go, Carta QR y Tienda Online.
              </p>
              {onUpgradeToPro && (
                <button
                  type="button"
                  onClick={onUpgradeToPro}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800"
                >
                  Actualizar a Plan Pro o Enterprise
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <form
                onSubmit={(e) => void handleCreateFlashOffer(e)}
                className="lg:col-span-5 space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-extrabold tracking-tight text-slate-900 flex items-center gap-1.5">
                      <Flame className="h-4 w-4 text-amber-600" />
                      Lanzar Oferta Flash en 10 seg
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Ideal para anti-merma del día o llenar mesas libres hoy.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFlashTitle('Cierre Anti-Merma 35% OFF');
                      setFlashDescription('Últimas porciones frescas del día hasta agotar cupo.');
                      setFlashDiscountType('percent');
                      setFlashDiscountPercent('35');
                      setFlashDurationMinutes('90');
                      setFlashTotalUnits('12');
                      setFlashChannel('all');
                    }}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                  >
                    + Anti-Merma 35% (90m)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFlashTitle('2x1 Relámpago por 2 horas');
                      setFlashDescription('Válido en salón y pedidos online hasta agotar stock.');
                      setFlashDiscountType('two_for_one');
                      setFlashDurationMinutes('120');
                      setFlashTotalUnits('20');
                      setFlashChannel('all');
                    }}
                    className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-blue-900 hover:bg-blue-100"
                  >
                    + 2x1 Flash (2h)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFlashTitle('Mesa Libre Ahora 25% OFF');
                      setFlashDescription('Solo mesas en salón durante la próxima hora.');
                      setFlashDiscountType('percent');
                      setFlashDiscountPercent('25');
                      setFlashDurationMinutes('60');
                      setFlashTotalUnits('10');
                      setFlashChannel('dine_in');
                    }}
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                  >
                    + Salón Ya 25% (1h)
                  </button>
                </div>

                <div className="space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Título visible para clientes
                    <input
                      type="text"
                      required
                      maxLength={90}
                      value={flashTitle}
                      onChange={(e) => setFlashTitle(e.target.value)}
                      placeholder="Ej: Últimas 10 Empanadas al 35% OFF"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700">
                    Plato específico (opcional · deja vacío para toda la carta)
                    <select
                      value={flashProductId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFlashProductId(val);
                        const prod = flashProducts.find((p) => String(p.id) === val);
                        if (prod && !flashTitle.trim()) {
                          setFlashTitle(`Flash en ${prod.name}`);
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      <option value="">Toda la carta (descuento al total)</option>
                      {flashProducts
                        .filter((p) => p.isAvailable)
                        .map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.name} ({formatARS(p.priceCents)})
                          </option>
                        ))}
                    </select>
                  </label>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Tipo de beneficio
                      <select
                        value={flashDiscountType}
                        onChange={(e) =>
                          setFlashDiscountType(e.target.value as FlashOfferDiscountType)
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      >
                        <option value="percent">% Descuento</option>
                        <option value="fixed_price">
                          {flashProductId ? 'Precio Flash ($)' : 'Monto fijo ($)'}
                        </option>
                        <option value="two_for_one">2x1 Relámpago</option>
                      </select>
                    </label>

                    {flashDiscountType === 'percent' && (
                      <label className="block text-xs font-semibold text-slate-700">
                        Descuento (%)
                        <input
                          type="number"
                          min={5}
                          max={90}
                          value={flashDiscountPercent}
                          onChange={(e) => setFlashDiscountPercent(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums"
                        />
                      </label>
                    )}

                    {flashDiscountType === 'fixed_price' && (
                      <label className="block text-xs font-semibold text-slate-700">
                        {flashProductId ? 'Precio Flash ($)' : 'Descuento ($)'}
                        <input
                          type="number"
                          min={1}
                          required
                          value={flashPricePesos}
                          onChange={(e) => setFlashPricePesos(e.target.value)}
                          placeholder={
                            selectedFlashProduct
                              ? `Menor a $${Math.round(selectedFlashProduct.priceCents / 100)}`
                              : 'Ej: 4500'
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums"
                        />
                      </label>
                    )}

                    {flashDiscountType === 'two_for_one' && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 flex items-center">
                        Aplica 2x1 automático por par pedido.
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Duración
                      <select
                        value={flashDurationMinutes}
                        onChange={(e) => setFlashDurationMinutes(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      >
                        <option value="30">30 minutos</option>
                        <option value="60">1 hora</option>
                        <option value="90">1 h 30 min</option>
                        <option value="120">2 horas</option>
                        <option value="180">3 horas</option>
                        <option value="240">4 horas</option>
                        <option value="360">6 horas</option>
                      </select>
                    </label>

                    <label className="block text-xs font-semibold text-slate-700">
                      Cupo máx. unidades
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={flashTotalUnits}
                        onChange={(e) => setFlashTotalUnits(e.target.value)}
                        placeholder="Vacío = ilimitado"
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Canal
                      <select
                        value={flashChannel}
                        onChange={(e) =>
                          setFlashChannel(e.target.value as 'all' | 'dine_in' | 'delivery')
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                      >
                        <option value="all">Salón + Online + Go</option>
                        <option value="dine_in">Solo Salón / Carta QR</option>
                        <option value="delivery">Solo Tienda Online</option>
                      </select>
                    </label>

                    {flashBranches.length > 1 && (
                      <label className="block text-xs font-semibold text-slate-700">
                        Sucursal
                        <select
                          value={flashBranchId}
                          onChange={(e) => setFlashBranchId(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                        >
                          <option value="">Todas las sucursales</option>
                          {flashBranches.map((br) => (
                            <option key={br.id} value={String(br.id)}>
                              {br.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>

                  <label className="block text-xs font-semibold text-slate-700">
                    Detalle corto (opcional)
                    <input
                      type="text"
                      maxLength={220}
                      value={flashDescription}
                      onChange={(e) => setFlashDescription(e.target.value)}
                      placeholder="Ej: Retiro inmediato o consumo en mesa"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Zap className="h-4 w-4 text-amber-400" />
                  {saving ? 'Publicando...' : 'Publicar Oferta Flash Ahora'}
                </button>
              </form>

              <div className="lg:col-span-7 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-extrabold tracking-tight text-slate-900">
                      Campañas Flash Activas e Historial ({flashOffers.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Los cupos se descuentan automáticamente en tiempo real al confirmar pedidos.
                    </p>
                  </div>
                  <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-900 tabular-nums">
                    {liveFlashCount} en vivo
                  </span>
                </div>

                {loading ? (
                  <p className="text-xs text-slate-500">Cargando Ofertas Flash...</p>
                ) : flashOffers.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                    Todavía no lanzaste Ofertas Flash. Usá un preset rápido a la izquierda para
                    publicar tu primera promo relámpago en SIBERICA Go y en tu carta.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {flashOffers.map((fo) => {
                      const live = isClientFlashOfferLive(fo, { channel: 'all', nowMs });
                      const remaining = getClientRemainingFlashUnits(fo);
                      const isExhausted = remaining !== null && remaining <= 0;
                      const isExpired = Date.parse(fo.endsAt) <= nowMs;
                      const countdown = formatFlashCountdown(fo.endsAt, nowMs);
                      const pctUsed =
                        fo.totalUnits && fo.totalUnits > 0
                          ? Math.min(100, Math.round((fo.claimedUnits / fo.totalUnits) * 100))
                          : 0;

                      return (
                        <div
                          key={fo.id}
                          className={`rounded-xl border p-4 text-xs space-y-2.5 ${
                            live
                              ? 'border-amber-300 bg-amber-50/40'
                              : 'border-slate-200 bg-slate-50/50'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-extrabold text-amber-300">
                                  {formatClientFlashBadge(fo)}
                                </span>
                                <span className="font-bold text-slate-900 text-sm">
                                  {fo.title}
                                </span>
                              </div>
                              <p className="text-slate-600">
                                {fo.productName ? (
                                  <>
                                    Plato: <strong>{fo.productName}</strong>
                                    {fo.originalPriceCents > 0 && fo.flashPriceCents > 0 && (
                                      <span className="ml-1.5 font-mono tabular-nums">
                                        <span className="line-through text-slate-400">
                                          {formatARS(fo.originalPriceCents)}
                                        </span>{' '}
                                        <strong className="text-emerald-700">
                                          {formatARS(fo.flashPriceCents)}
                                        </strong>
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <span>Toda la carta</span>
                                )}
                                {' · '}
                                {PROMO_CHANNEL_LABELS[fo.channel] || fo.channel}
                                {fo.branchName ? ` · ${fo.branchName}` : ''}
                              </p>
                              {fo.description && (
                                <p className="text-[11px] text-slate-500">{fo.description}</p>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {live ? (
                                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-mono text-[11px] font-extrabold text-amber-800 tabular-nums">
                                  <Clock className="h-3.5 w-3.5 text-amber-600" />
                                  {countdown}
                                </span>
                              ) : (
                                <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600">
                                  {!fo.isActive
                                    ? 'Detenida'
                                    : isExhausted
                                      ? 'Agotada'
                                      : isExpired
                                        ? 'Finalizada'
                                        : 'Inactiva'}
                                </span>
                              )}

                              {fo.isActive && !isExpired && !isExhausted && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleStopFlashOffer(fo.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  <StopCircle className="h-3.5 w-3.5 text-rose-600" />
                                  Detener
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleDeleteFlashOffer(fo.id)}
                                className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                                title="Eliminar Oferta Flash"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {fo.totalUnits !== null && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 tabular-nums">
                                <span>
                                  Cupo reclamado: {fo.claimedUnits} / {fo.totalUnits} unidades
                                </span>
                                <span>
                                  {remaining === 0 ? 'Sin stock flash' : `Quedan ${remaining} u.`}
                                </span>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full transition-all ${
                                    remaining === 0 ? 'bg-slate-500' : 'bg-amber-500'
                                  }`}
                                  style={{ width: `${pctUsed}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'delivery' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={(e) => void handleSaveDeliverySettings(e)}
            className="lg:col-span-7 space-y-5 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-extrabold tracking-tight text-slate-900">
                  Tienda Online Propia (`/pedir/{tenant.slug}`)
                </h2>
                <p className="text-xs text-slate-500">
                  Recibí pedidos de Delivery y Take-Away sin pagar comisiones del 25-30%.
                </p>
              </div>
              {!planFeatures.onlineDeliveryStore && (
                <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 border border-amber-200">
                  Requiere Plan Pro+
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={deliveryEnabled}
                  onChange={(e) => setDeliveryEnabled(e.target.checked)}
                  className="h-4 w-4 accent-blue-700"
                />
                Habilitar Delivery Propio
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-slate-200 p-3 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={pickupEnabled}
                  onChange={(e) => setPickupEnabled(e.target.checked)}
                  className="h-4 w-4 accent-blue-700"
                />
                Habilitar Retiro en Local (Take-Away)
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="block text-xs font-semibold text-slate-700">
                Costo envío base ($)
                <input
                  type="number"
                  min={0}
                  value={deliveryFeePesos}
                  onChange={(e) => setDeliveryFeePesos(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Gratis desde ($)
                <input
                  type="number"
                  min={0}
                  value={freeDeliveryAbovePesos}
                  onChange={(e) => setFreeDeliveryAbovePesos(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Mínimo envío ($)
                <input
                  type="number"
                  min={0}
                  value={deliveryMinOrderPesos}
                  onChange={(e) => setDeliveryMinOrderPesos(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Demora est. (min)
                <input
                  type="number"
                  min={10}
                  max={180}
                  value={deliveryEtaMinutes}
                  onChange={(e) => setDeliveryEtaMinutes(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </label>
            </div>

            {/* ZONAS DE DELIVERY */}
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <p className="text-xs font-bold text-slate-800">Zonas de cobertura y tarifas</p>
              {zones.map((z) => (
                <div
                  key={z.id}
                  className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-xs border border-slate-200"
                >
                  <span>
                    <strong>{z.name}</strong> · {formatARS(z.feePesos * 100)} · {z.etaMinutes} min
                  </span>
                  <button
                    type="button"
                    onClick={() => setZones((prev) => prev.filter((x) => x.id !== z.id))}
                    className="text-rose-600 hover:underline"
                  >
                    Quitar
                  </button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2 pt-1">
                <input
                  type="text"
                  value={newZoneName}
                  onChange={(e) => setNewZoneName(e.target.value)}
                  placeholder="Zona (ej: Centro / Palermo)"
                  className="min-w-[140px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  value={newZoneFee}
                  onChange={(e) => setNewZoneFee(e.target.value)}
                  placeholder="$ Envío"
                  className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
                <input
                  type="number"
                  value={newZoneEta}
                  onChange={(e) => setNewZoneEta(e.target.value)}
                  placeholder="Min"
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newZoneName.trim()) return;
                    setZones((prev) => [
                      ...prev,
                      {
                        id: `zn-${Date.now().toString(36)}`,
                        name: newZoneName.trim(),
                        feePesos: Math.max(0, Number(newZoneFee) || 0),
                        etaMinutes: Math.max(10, Number(newZoneEta) || 35),
                      },
                    ]);
                    setNewZoneName('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Zona
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-950">
              <p className="font-bold flex items-center gap-1.5">
                <MessageCircle className="h-4 w-4 text-emerald-700" />
                Contacto por WhatsApp Web a costo $0
              </p>
              <p className="mt-1 text-[11px] text-emerald-900">
                Cada pedido entrante genera automáticamente un botón para escribirle al cliente por
                WhatsApp Web (`wa.me`) desde la PC o celular de caja sin pagar API de Meta.
              </p>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Guardar Tienda Online & Zonas'}
            </button>
          </form>

          {/* COLUMNA DERECHA: LINKS, QR Y ÚLTIMOS PEDIDOS */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
              <h3 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                Enlace público y QR para redes / Instagram
              </h3>
              <div className="flex items-center gap-4">
                <div className="rounded-xl border border-slate-200 bg-white p-2">
                  <QRCodeSVG value={storePublicUrl} size={96} />
                </div>
                <div className="min-w-0 flex-1 space-y-2 text-xs">
                  <p className="truncate font-mono font-semibold text-blue-800">{storePublicUrl}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(storePublicUrl);
                        setCopiedUrl('store');
                        setTimeout(() => setCopiedUrl(null), 1800);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copiedUrl === 'store' ? 'Copiado' : 'Copiar link'}
                    </button>
                    <a
                      href={`/pedir/${encodeURIComponent(tenant.slug)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 font-semibold text-white hover:bg-slate-800"
                    >
                      Abrir tienda <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                  Pedidos Online Recientes ({deliveryOrders.length})
                </h3>
                <ShoppingBag className="h-4 w-4 text-blue-700" />
              </div>
              {loading ? (
                <p className="text-xs text-slate-500">Cargando pedidos...</p>
              ) : deliveryOrders.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Todavía no ingresaron pedidos por Delivery o Retiro en Local.
                </p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {deliveryOrders.map((ord) => {
                    const waUrl = buildWhatsAppUrl(
                      ord.deliveryCustomerPhone,
                      `Hola ${ord.deliveryCustomerName || ''}! Te escribimos desde ${tenant.name} por tu pedido #${ord.id} (${formatARS(ord.totalCents)}). Estado actual: ${ord.status}.`,
                    );
                    return (
                      <div
                        key={ord.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900">
                            #{ord.id} ·{' '}
                            {ORDER_CHANNEL_LABELS[ord.orderChannel || 'dine_in'] || ord.tableCode}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {ord.deliveryCustomerName || 'Cliente'} ·{' '}
                            {ord.deliveryAddress || ord.trackingCode}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                              title="Avisar al cliente por WhatsApp Web ($0)"
                            >
                              <MessageCircle className="h-3 w-3" />
                              WhatsApp
                            </a>
                          )}
                          <div className="text-right font-mono">
                            <p className="font-bold text-slate-900 tabular-nums">
                              {formatARS(ord.totalCents)}
                            </p>
                            <p className="text-[11px] text-blue-700">{ord.status}</p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'promos' && (
        <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-blue-700" />
              <h2 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                Promociones Automáticas, Happy Hour &amp; Cupones ({promotions.length})
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {!planFeatures.promotionsAndCoupons && (
                <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 border border-amber-200">
                  Requiere Plan Pro+
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setPromoName('Happy Hour 2x1');
                  setPromoCode('');
                  setPromoType('happy_hour_2x1');
                  setPromoValue('0');
                  setPromoMinPesos('0');
                  setPromoChannel('all');
                  setPromoStartHour('18');
                  setPromoEndHour('21');
                  setPromoDays([3, 4, 5, 6]);
                }}
                className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
              >
                + Preset Happy Hour 2x1 (Mié-Sáb 18–21h)
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleCreatePromo(e)} className="grid grid-cols-1 gap-2.5 sm:grid-cols-6">
            <input
              type="text"
              required
              value={promoName}
              onChange={(e) => setPromoName(e.target.value)}
              placeholder="Nombre (ej: Happy Hour 2x1)"
              className="sm:col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="Cupón (vacío=auto)"
              className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
            />
            <select
              value={promoType}
              onChange={(e) => setPromoType(e.target.value as PromotionType)}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              <option value="percent_discount">% Descuento</option>
              <option value="fixed_discount">$ Fijo</option>
              <option value="happy_hour_2x1">Happy Hour 2x1</option>
              <option value="free_delivery">Envío Gratis</option>
            </select>
            <input
              type="number"
              min={0}
              value={promoValue}
              onChange={(e) => setPromoValue(e.target.value)}
              placeholder="Valor"
              className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
            />
            <button
              type="submit"
              disabled={saving || !planFeatures.promotionsAndCoupons}
              className="min-h-[38px] rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Crear Promo
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <label className="flex items-center gap-1.5">
              Mínimo ($):
              <input
                type="number"
                min={0}
                value={promoMinPesos}
                onChange={(e) => setPromoMinPesos(e.target.value)}
                className="w-20 rounded-lg border border-slate-300 px-2 py-1 font-mono text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5">
              Desde (hs):
              <input
                type="number"
                min={0}
                max={23}
                value={promoStartHour}
                onChange={(e) => setPromoStartHour(e.target.value)}
                className="w-16 rounded-lg border border-slate-300 px-2 py-1 font-mono text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5">
              Hasta (hs):
              <input
                type="number"
                min={0}
                max={23}
                value={promoEndHour}
                onChange={(e) => setPromoEndHour(e.target.value)}
                className="w-16 rounded-lg border border-slate-300 px-2 py-1 font-mono text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5">
              Canal:
              <select
                value={promoChannel}
                onChange={(e) =>
                  setPromoChannel(e.target.value as 'all' | 'dine_in' | 'delivery')
                }
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                <option value="all">Salón + Tienda Online</option>
                <option value="dine_in">Solo Mesa QR / Salón</option>
                <option value="delivery">Solo Tienda Online</option>
              </select>
            </label>
            <div className="flex flex-wrap items-center gap-1">
              {[
                { d: 1, lbl: 'Lu' },
                { d: 2, lbl: 'Ma' },
                { d: 3, lbl: 'Mi' },
                { d: 4, lbl: 'Ju' },
                { d: 5, lbl: 'Vi' },
                { d: 6, lbl: 'Sá' },
                { d: 0, lbl: 'Do' },
              ].map((day) => {
                const active = promoDays.includes(day.d);
                return (
                  <button
                    key={day.d}
                    type="button"
                    onClick={() =>
                      setPromoDays((prev) =>
                        prev.includes(day.d)
                          ? prev.filter((x) => x !== day.d)
                          : [...prev, day.d],
                      )
                    }
                    className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                      active
                        ? 'bg-blue-700 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {day.lbl}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Las promos automáticas (sin cupón) se muestran y aplican solas dentro de su día y horario argentino (ahora:{' '}
            <strong className="font-mono">
              {DAY_SHORT_LABELS[getClientArgentinaTimeParts().dayOfWeek]}{' '}
              {String(getClientArgentinaTimeParts().hour).padStart(2, '0')}hs
            </strong>
            ) en Carta QR, App Mozos y Tienda Online según el canal elegido.
          </p>

          <div className="space-y-2">
            {promotions.map((pr) => {
              const isLiveNow =
                pr.code.trim() === ''
                  ? isClientPromotionActiveNow(
                      pr,
                      pr.channel === 'delivery' ? 'delivery' : 'dine_in',
                    )
                  : pr.isActive;
              const daysLabel =
                Array.isArray(pr.daysOfWeekJson) && pr.daysOfWeekJson.length > 0
                  ? pr.daysOfWeekJson.map((d) => DAY_SHORT_LABELS[d] ?? d).join(', ')
                  : 'Todos los días';
              return (
                <div
                  key={pr.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900">{pr.name}</span>
                      <span className="font-mono text-blue-800">
                        {pr.code ? `[${pr.code}]` : '[Automática]'}
                      </span>
                      {pr.isActive && pr.code.trim() === '' && (
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                            isLiveNow
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {isLiveNow ? 'Vigente ahora' : 'Programada (fuera de horario)'}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-500">
                      {PROMO_TYPE_LABELS[pr.type]}
                      {pr.type === 'happy_hour_2x1' || pr.type === 'free_delivery'
                        ? ''
                        : pr.type === 'percent_discount'
                          ? ` (${pr.value}%)`
                          : ` ($${pr.value})`}
                      {' · '}
                      {daysLabel} · {pr.startHour}h–{pr.endHour}h ·{' '}
                      {PROMO_CHANNEL_LABELS[pr.channel] || pr.channel} · Usos: {pr.usageCount}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/admin/promotions/${pr.id}`, {
                          method: 'PATCH',
                          headers: authHeaders,
                          body: JSON.stringify({ tenantId: tenant.id, isActive: !pr.isActive }),
                        });
                        await loadWorkspace();
                      }}
                      className={`rounded-lg px-2.5 py-1 font-semibold ${
                        pr.isActive
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {pr.isActive ? 'Activa' : 'Pausada'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch(`/api/admin/promotions/${pr.id}?tenantId=${tenant.id}`, {
                          method: 'DELETE',
                          headers: authHeaders,
                        });
                        await loadWorkspace();
                      }}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'messaging' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-4">
            <form
              onSubmit={(e) => void handleSendTest(e)}
              className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-blue-700" />
                <h2 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                  Probar Email Transaccional (SMTP)
                </h2>
              </div>
              <p className="text-xs leading-relaxed text-slate-500">
                Si las credenciales SMTP del sistema están cargadas, envía el correo real al instante.
                Si no, registra el aviso en la bitácora para revisión.
              </p>
              <input
                type="email"
                required
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                placeholder="cliente@correo.com"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
              <textarea
                rows={3}
                value={testBody}
                onChange={(e) => setTestBody(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-700 text-xs font-bold text-white shadow-xs transition-colors hover:bg-blue-800"
              >
                <Send className="h-3.5 w-3.5" />
                Enviar Email de Prueba
              </button>
            </form>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <MessageCircle className="h-4 w-4 text-emerald-700" />
                WhatsApp sin costo de API ($0/mes)
              </p>
              <p className="text-[11px] text-emerald-900 leading-relaxed">
                Los botones de WhatsApp en Caja (Ticket Sin Papel), Reservas y Pedidos Online abren
                directamente <strong>wa.me</strong> en tu WhatsApp Web o celular con el mensaje
                prearmado. No necesitás pagar suscripción oficial de Meta.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
            <h3 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
              Bitácora de Emails Despachados ({messageLogs.length})
            </h3>
            {messageLogs.length === 0 ? (
              <p className="text-xs text-slate-500">Sin mensajes despachados todavía.</p>
            ) : (
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {messageLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-slate-200 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {log.channel === 'whatsapp' ? 'WhatsApp' : 'Email'} · {log.recipient}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          log.status === 'sent'
                            ? 'bg-emerald-50 text-emerald-800'
                            : log.status === 'failed'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {log.status}
                        {log.providerMessageId ? ` (${log.providerMessageId})` : ''}
                      </span>
                    </div>
                    <p className="text-slate-600">{log.body}</p>
                    {log.errorMessage && <p className="text-rose-600">{log.errorMessage}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
