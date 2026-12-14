import { useState } from 'react';
import { formatARS, type BillingCycle, type SaasPlanRecord } from '../../types.ts';

interface SaasRoiCalculatorProps {
  plans: SaasPlanRecord[];
  billingCycle: BillingCycle;
  onSelectPlan: (code: string) => void;
}

type VenuePresetKey = 'cafe' | 'resto' | 'delivery';

interface VenuePreset {
  key: VenuePresetKey;
  label: string;
  ordersPerDay: number;
  avgTicketArs: number;
  deliverySharePct: number;
  gatewayFeePct: number;
}

const VENUE_PRESETS: VenuePreset[] = [
  {
    key: 'cafe',
    label: 'Cafetería / Bar',
    ordersPerDay: 45,
    avgTicketArs: 11000,
    deliverySharePct: 10,
    gatewayFeePct: 3.5,
  },
  {
    key: 'resto',
    label: 'Restaurante / Parrilla',
    ordersPerDay: 28,
    avgTicketArs: 24000,
    deliverySharePct: 25,
    gatewayFeePct: 4.0,
  },
  {
    key: 'delivery',
    label: 'Local con mucho Delivery',
    ordersPerDay: 38,
    avgTicketArs: 18000,
    deliverySharePct: 45,
    gatewayFeePct: 4.0,
  },
];

const WORKING_DAYS_PER_MONTH = 26;
const APP_COMMISSION_RATE = 0.25;
const MIGRATED_DELIVERY_SHARE = 0.4;
const DIRECT_TRANSFER_SHARE = 0.35;
const QR_UPSELL_RATE = 0.04;

export function SaasRoiCalculator({
  plans,
  billingCycle,
  onSelectPlan,
}: SaasRoiCalculatorProps) {
  const [activePreset, setActivePreset] = useState<VenuePresetKey | 'custom'>('resto');
  const [ordersPerDay, setOrdersPerDay] = useState(28);
  const [avgTicketArs, setAvgTicketArs] = useState(24000);
  const [deliverySharePct, setDeliverySharePct] = useState(25);
  const [gatewayFeePct, setGatewayFeePct] = useState(4.0);

  const applyPreset = (preset: VenuePreset) => {
    setActivePreset(preset.key);
    setOrdersPerDay(preset.ordersPerDay);
    setAvgTicketArs(preset.avgTicketArs);
    setDeliverySharePct(preset.deliverySharePct);
    setGatewayFeePct(preset.gatewayFeePct);
  };

  const proPlanObj =
    plans.find((p) => p.code === 'Pro') || plans.find((p) => p.isFeatured) || plans[0] || null;
  const proMonthlyEquivalentCents = proPlanObj
    ? billingCycle === 'annual'
      ? Math.round(proPlanObj.annualPriceCents / 12)
      : proPlanObj.monthlyPriceCents
    : 5490000;
  const proMonthlyArs = Math.round(proMonthlyEquivalentCents / 100);

  const monthlyOrders = ordersPerDay * WORKING_DAYS_PER_MONTH;
  const monthlyRevenueArs = monthlyOrders * avgTicketArs;

  // 1) Ventas por apps externas (PedidosYa/Rappi) vs ahorro migrando 40% a tienda propia /pedir
  const deliveryAppRevenueArs = Math.round(monthlyRevenueArs * (deliverySharePct / 100));
  const currentAppFeesArs = Math.round(deliveryAppRevenueArs * APP_COMMISSION_RATE);
  const directDeliverySavingsArs = Math.round(currentAppFeesArs * MIGRATED_DELIVERY_SHARE);

  // 2) Ventas en salón / directas y ahorro en aranceles pasando 35% de tarjeta/posnet a Alias directo
  const directVenueRevenueArs = Math.max(0, monthlyRevenueArs - deliveryAppRevenueArs);
  const posnetSavingsArs = Math.round(
    directVenueRevenueArs * DIRECT_TRANSFER_SHARE * (gatewayFeePct / 100),
  );

  // 3) Consumo extra conservador (+4% en salón) por fotos, variantes y sugerencias en carta QR
  const qrUpsellArs = Math.round(directVenueRevenueArs * QR_UPSELL_RATE);

  const grossBenefitArs = directDeliverySavingsArs + posnetSavingsArs + qrUpsellArs;
  const netBenefitArs = grossBenefitArs - proMonthlyArs;
  const roiMultiple =
    proMonthlyArs > 0 ? Math.max(1, Math.round(grossBenefitArs / proMonthlyArs)) : 0;

  // Cuántos pedidos directos recuperados de apps (o pedidos extra) pagan el plan Pro
  const savingsPerMigratedOrderArs = Math.max(1, Math.round(avgTicketArs * APP_COMMISSION_RATE));
  const ordersToBreakEven =
    deliverySharePct > 0
      ? Math.max(1, Math.ceil(proMonthlyArs / savingsPerMigratedOrderArs))
      : Math.max(1, Math.ceil(proMonthlyArs / Math.max(1, avgTicketArs)));

  return (
    <section id="roi" className="border-b border-[#DCE5F0] bg-[#F3F6FA] py-14">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
              Simulador de ahorro mensual
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#061B36] sm:text-3xl text-balance">
              Calculá en 15 segundos si SIBERICA Pro se paga solo en tu local
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Cargá los números reales de tu restaurante. Comparamos la plata que hoy perdés en
              comisiones contra un ahorro realista usando tu tienda directa{' '}
              <span className="font-semibold text-[#061B36]">/pedir</span>, cobros por transferencia
              y carta QR.
            </p>
          </div>

          <div
            role="group"
            aria-label="Rubro de ejemplo"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5F0] bg-white p-1 self-start lg:self-auto"
          >
            {VENUE_PRESETS.map((preset) => {
              const isSelected = activePreset === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={`min-h-[40px] rounded-lg px-3.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-[#061B36] text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#061B36]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 rounded-2xl border border-[#DCE5F0] bg-white p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-5">
              <div>
                <div className="flex items-center justify-between gap-3 text-xs font-bold text-[#061B36]">
                  <span>1. Mesas o pedidos atendidos por día</span>
                  <span className="font-mono text-sm text-blue-700 tabular-nums whitespace-nowrap shrink-0">
                    {ordersPerDay}/día · {monthlyOrders}/mes
                  </span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={150}
                  step={1}
                  value={ordersPerDay}
                  onChange={(e) => {
                    setActivePreset('custom');
                    setOrdersPerDay(Number(e.target.value));
                  }}
                  aria-label="Mesas o pedidos atendidos por día"
                  className="mt-2 w-full accent-blue-700"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Calculado sobre {WORKING_DAYS_PER_MONTH} días abiertos al mes (salón + delivery).
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between gap-3 text-xs font-bold text-[#061B36]">
                  <span>2. Gasto promedio por mesa o pedido</span>
                  <span className="font-mono text-sm text-blue-700 tabular-nums whitespace-nowrap shrink-0">
                    {formatARS(avgTicketArs * 100)}
                  </span>
                </div>
                <input
                  type="range"
                  min={6000}
                  max={80000}
                  step={1000}
                  value={avgTicketArs}
                  onChange={(e) => {
                    setActivePreset('custom');
                    setAvgTicketArs(Number(e.target.value));
                  }}
                  aria-label="Gasto promedio por mesa o pedido"
                  className="mt-2 w-full accent-blue-700"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-3 text-xs font-bold text-[#061B36]">
                  <span>3. Parte de tus ventas que entra por PedidosYa / Rappi</span>
                  <span className="font-mono text-sm text-blue-700 tabular-nums whitespace-nowrap shrink-0">
                    {deliverySharePct}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={5}
                  value={deliverySharePct}
                  onChange={(e) => {
                    setActivePreset('custom');
                    setDeliverySharePct(Number(e.target.value));
                  }}
                  aria-label="Porcentaje de ventas por PedidosYa o Rappi"
                  className="mt-2 w-full accent-blue-700"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Esas apps cobran ~25% por pedido ({formatARS(currentAppFeesArs * 100)}/mes en tu
                  caso). Proyectamos pasar solo 4 de cada 10 a tu tienda{' '}
                  <span className="font-semibold text-slate-700">/pedir</span>.
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between gap-3 text-xs font-bold text-[#061B36]">
                  <span>4. Comisión promedio de tu posnet / tarjetas / QR pago</span>
                  <span className="font-mono text-sm text-blue-700 tabular-nums whitespace-nowrap shrink-0">
                    {gatewayFeePct.toFixed(1)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={8}
                  step={0.5}
                  value={gatewayFeePct}
                  onChange={(e) => {
                    setActivePreset('custom');
                    setGatewayFeePct(Number(e.target.value));
                  }}
                  aria-label="Comisión promedio de posnet o tarjetas"
                  className="mt-2 w-full accent-blue-700"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Estimamos que un 35% de los cobros del salón pasa a transferencia directa a tu
                  Alias sin comisión.
                </p>
              </div>
            </div>

            <div className="border-t border-[#DCE5F0] pt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>Facturación bruta estimada del mes</span>
              <span className="font-mono text-base font-extrabold text-[#061B36] tabular-nums">
                {formatARS(monthlyRevenueArs * 100)}
              </span>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-[#061B36] bg-[#061B36] p-6 text-white flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-xs font-bold uppercase tracking-wider text-sky-400">
                  Comparación mensual estimada
                </p>
                <span className="font-mono text-xs font-bold text-sky-300 tabular-nums whitespace-nowrap shrink-0">
                  Retorno {roiMultiple}x
                </span>
              </div>

              <div className="space-y-3 border-y border-white/10 py-4 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      Ahorro pasando delivery a tu /pedir
                    </span>
                    <span className="font-mono font-bold text-emerald-400 tabular-nums whitespace-nowrap shrink-0">
                      +{formatARS(directDeliverySavingsArs * 100)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    40% de {formatARS(currentAppFeesArs * 100)} que hoy pagás en comisiones de apps
                  </p>
                </div>

                <div className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      Ahorro en posnet cobrando por Alias
                    </span>
                    <span className="font-mono font-bold text-emerald-400 tabular-nums whitespace-nowrap shrink-0">
                      +{formatARS(posnetSavingsArs * 100)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {gatewayFeePct.toFixed(1)}% evitado sobre 35% de ventas directas del salón
                  </p>
                </div>

                <div className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      Consumo extra en carta QR (+4%)
                    </span>
                    <span className="font-mono font-bold text-emerald-400 tabular-nums whitespace-nowrap shrink-0">
                      +{formatARS(qrUpsellArs * 100)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Bebidas y postres sugeridos sin esperar al mozo en salón
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-3">
                  <span className="text-slate-300">
                    Abono SIBERICA Pro ({billingCycle === 'annual' ? 'plan anual' : 'mensual'})
                  </span>
                  <span className="font-mono font-bold text-rose-300 tabular-nums whitespace-nowrap shrink-0">
                    -{formatARS(proMonthlyEquivalentCents)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs text-slate-300">
                  Ganancia + ahorro neto a favor de tu local por mes
                </p>
                <p className="font-mono text-3xl font-extrabold text-sky-300 tabular-nums">
                  {netBenefitArs >= 0 ? '+' : ''}
                  {formatARS(netBenefitArs * 100)}
                </p>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {deliverySharePct > 0
                    ? `En criollo: con recuperar apenas ${ordersToBreakEven} pedidos de delivery al mes hacia tu tienda propia ya cubrís el abono Pro.`
                    : `En criollo: con sumar ${ordersToBreakEven} mesas o ventas extra en todo el mes ya cubrís el abono Pro.`}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => onSelectPlan('Pro')}
                className="flex-1 min-h-[44px] rounded-xl bg-blue-600 px-4 text-xs font-bold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                Probar Pro 14 días gratis
              </button>
              <button
                type="button"
                onClick={() => onSelectPlan('Starter')}
                className="min-h-[44px] rounded-xl border border-white/20 bg-white/5 px-4 text-xs font-bold text-white hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                Empezar con Free $0
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
