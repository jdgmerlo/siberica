import {
  ArrowRight,
  BrainCircuit,
  Calculator,
  Check,
  ChefHat,
  CreditCard,
  PackageCheck,
  Play,
  QrCode,
  Send,
  Smartphone,
  Star,
  TrendingUp,
  Truck,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useWebSocketRoom } from '../hooks/useWebSocketRoom.ts';
import { apiRequest } from '../services/apiClient.ts';
import {
  PLAN_FEATURE_LABELS,
  formatARS,
  type BillingCycle,
  type PlanFeatureCategory,
  type SaasPlanRecord,
} from '../types.ts';
import { InlineErrorAlert } from './ErrorReporterProvider.tsx';
import { SibericaLogo } from './SibericaLogo.tsx';
import { SaasComparisonMatrix } from './landing/SaasComparisonMatrix.tsx';
import {
  SaasOnboardingWizard,
  type OnboardingAuthSuccessPayload,
} from './landing/SaasOnboardingWizard.tsx';
import { SaasRoiCalculator } from './landing/SaasRoiCalculator.tsx';

export type { OnboardingAuthSuccessPayload };

interface SaasLandingAppProps {
  onAuthComplete: (
    payload: OnboardingAuthSuccessPayload,
    options?: { openImport?: boolean; initialRoute?: 'admin' | 'waiter' },
  ) => void;
}

export function SaasLandingApp({ onAuthComplete }: SaasLandingAppProps) {
  const [plans, setPlans] = useState<SaasPlanRecord[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [systemVersion, setSystemVersion] = useState<string>('1.0.0');
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedPlanCode, setSelectedPlanCode] = useState('Pro');

  // B2B Lead / Demo Request Form
  const [leadRestaurant, setLeadRestaurant] = useState('');
  const [leadContact, setLeadContact] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadCity, setLeadCity] = useState('Buenos Aires');
  const [leadPlanInterest, setLeadPlanInterest] = useState('Pro');
  const [leadTablesEst, setLeadTablesEst] = useState('18');
  const [leadNotes, setLeadNotes] = useState('');
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadSuccess, setLeadSuccess] = useState<string | null>(null);
  const [leadError, setLeadError] = useState<string | null>(null);

  const handleStartLiveDemo = async () => {
    setDemoError(null);
    setDemoLoading(true);
    try {
      const data = await apiRequest<OnboardingAuthSuccessPayload>('/api/public/demo-session', {
        method: 'POST',
        fallbackError: 'No se pudo iniciar la demo en vivo.',
      });
      onAuthComplete(data, { initialRoute: 'waiter' });
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'No se pudo iniciar la demo en vivo.');
    } finally {
      setDemoLoading(false);
    }
  };

  const loadPublicPlans = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoadingPlans(true);
    setPlansError(null);
    try {
      const data = await apiRequest<{ plans?: SaasPlanRecord[] }>('/api/public/plans', {
        fallbackError: 'No se pudieron cargar los planes.',
      });
      const loaded: SaasPlanRecord[] = data.plans || [];
      setPlans(loaded);
      setSelectedPlanCode((prev) => {
        if (loaded.length === 0 || loaded.some((p) => p.code === prev)) return prev;
        const featured = loaded.find((p) => p.isFeatured) || loaded[0];
        return featured.code;
      });
    } catch (err) {
      setPlansError(err instanceof Error ? err.message : 'Error cargando planes SaaS.');
    } finally {
      if (showSpinner) setLoadingPlans(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicPlans(true);
    apiRequest<{ systemVersion?: string }>('/api/public/saas-info')
      .then((data) => {
        if (data?.systemVersion) setSystemVersion(String(data.systemVersion));
      })
      .catch(() => {});
    const handleRefresh = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void loadPublicPlans(false);
      }
    };
    window.addEventListener('focus', handleRefresh);
    document.addEventListener('visibilitychange', handleRefresh);
    return () => {
      window.removeEventListener('focus', handleRefresh);
      document.removeEventListener('visibilitychange', handleRefresh);
    };
  }, [loadPublicPlans]);

  useWebSocketRoom({
    mode: 'public_plans',
    onEvent: (event, payload) => {
      if (event === 'ws:ready') {
        if ((payload as { reconnected?: boolean } | null)?.reconnected) {
          void loadPublicPlans(false);
        }
        return;
      }
      if (event === 'plan:updated' && payload) {
        const updated = payload as SaasPlanRecord;
        setPlans((prev) => {
          const exists = prev.some((p) => p.id === updated.id);
          const next = exists
            ? prev.map((p) => (p.id === updated.id ? updated : p))
            : [...prev, updated];
          return next
            .filter((p) => p.isActive)
            .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
        });
      }
    },
  });

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const selectPlanAndScroll = (code: string) => {
    setSelectedPlanCode(code);
    setStep(1);
    scrollToSection('registro');
  };

  const handleLeadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLeadError(null);
    setLeadSuccess(null);
    setLeadSubmitting(true);
    try {
      await apiRequest('/api/public/leads', {
        method: 'POST',
        body: {
          restaurantName: leadRestaurant.trim(),
          contactName: leadContact.trim(),
          email: leadEmail.trim(),
          phone: leadPhone.trim(),
          city: leadCity.trim(),
          planInterest: leadPlanInterest,
          tablesCountEstimate: Number(leadTablesEst) || 10,
          notes: leadNotes.trim(),
        },
        fallbackError: 'No se pudo enviar tu consulta.',
      });
      setLeadRestaurant('');
      setLeadContact('');
      setLeadEmail('');
      setLeadPhone('');
      setLeadNotes('');
      setLeadSuccess(
        'Recibimos tu solicitud. Un especialista comercial se va a contactar para coordinar la demo en vivo.',
      );
    } catch (err) {
      setLeadError(err instanceof Error ? err.message : 'Error enviando consulta.');
    } finally {
      setLeadSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex flex-col">
      {/* 3-ZONE TOP BAR */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#061B36]/95 text-white backdrop-blur-md">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <a href="/" className="whitespace-nowrap shrink-0">
            <SibericaLogo variant="dark" size="md" />
          </a>

          <nav className="hidden items-center gap-6 md:flex">
            <button
              type="button"
              onClick={() => scrollToSection('como-funciona')}
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-slate-300 transition-colors hover:text-white"
            >
              Cómo funciona
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('capacidades')}
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-slate-300 transition-colors hover:text-white"
            >
              Capacidades
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('planes')}
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-slate-300 transition-colors hover:text-white"
            >
              Planes
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('roi')}
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-sky-300 transition-colors hover:text-white"
            >
              Calculadora ROI
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('comparativa')}
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-slate-300 transition-colors hover:text-white"
            >
              Comparativa
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => selectPlanAndScroll('Starter')}
              className="min-h-[38px] whitespace-nowrap shrink-0 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white transition-colors hover:bg-blue-700"
            >
              Empezar gratis $0
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* DARK OBSIDIAN HERO SECTION */}
        <section className="border-b border-white/10 bg-[#061B36] text-white">
          <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:py-16 space-y-10">
            <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
              <div className="flex flex-col justify-center space-y-5 lg:col-span-6">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-400">
                  Rentabilidad Gastronómica Real · Argentina
                </p>
                <h1 className="font-display text-[clamp(2.15rem,4vw,3.35rem)] font-extrabold leading-[1.08] tracking-tight text-white text-balance">
                  Llená tus mesas los días flojos, frená la merma y protegé tus 5★ en Google.
                </h1>
                <p className="max-w-xl text-base leading-relaxed text-slate-300">
                  Arrancá hoy con <strong className="text-white">Carta QR gratis ($0/mes, sin tarjeta)</strong> en <strong className="text-sky-300">SIBERICA Go</strong>. Escala a <strong className="text-white">Pro</strong> con Ofertas Flash en vivo, Mozo IA, KDS, stock y ARCA, o elegí <strong className="text-sky-300">Enterprise</strong> con <strong className="text-white">SIBERICA Brain (piloto automático)</strong> y Pulso Móvil (<code className="font-mono text-sky-300">/pulso</code>).
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={demoLoading}
                    onClick={() => void handleStartLiveDemo()}
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-extrabold text-[#061B36] transition-colors hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {demoLoading ? 'Abriendo local demo...' : 'Probar salón, cocina y QR ahora (10s)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPlanAndScroll('Starter')}
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
                  >
                    Crear Carta Gratis ($0)
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToSection('roi')}
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/10 whitespace-nowrap"
                  >
                    <Calculator className="h-4 w-4 text-sky-400" />
                    Calcular mi ROI
                  </button>
                  <a
                    href="/go"
                    className="inline-flex min-h-[46px] items-center px-3 text-xs font-semibold text-amber-300 underline-offset-4 hover:text-amber-200 hover:underline whitespace-nowrap"
                  >
                    Ver SIBERICA Go en vivo
                  </a>
                </div>
                {demoError && (
                  <p className="text-xs font-semibold text-rose-300">{demoError}</p>
                )}
              </div>

              <div className="lg:col-span-6">
                <div className="relative h-full min-h-[260px] overflow-hidden rounded-2xl border border-white/10 bg-[#0C284D]">
                  <img
                    src="/src/assets/images/hero_restaurant_dining_1795403950356.jpg"
                    alt="Salón de restaurante argentino con atención y gestión digital por mesa"
                    referrerPolicy="no-referrer"
                    className="aspect-video h-full w-full object-cover lg:aspect-auto lg:h-full"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#061B36]/80 via-[#061B36]/15 to-transparent" />
                </div>
              </div>
            </div>

            {/* FULL-WIDTH PROOF STRIP */}
            <dl className="grid grid-cols-2 gap-6 border-t border-white/10 pt-6 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-slate-400">Starter Free · Entrada</dt>
                <dd className="mt-1 font-mono text-lg font-extrabold text-white tabular-nums">
                  $0 / mes · Sin tarjeta
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Demanda B2C · Pro &amp; Ent.</dt>
                <dd className="mt-1 font-mono text-lg font-extrabold text-sky-400">
                  Ofertas Flash + Mozo IA
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Piloto Automático · Enterprise</dt>
                <dd className="mt-1 font-mono text-lg font-extrabold text-white">
                  SIBERICA Brain + /pulso
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Stock &amp; Fiscal ARCA</dt>
                <dd className="mt-1 font-mono text-lg font-extrabold text-white">
                  Stock simple + Factura A·B·C
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* WORKFLOW BENTO SHOWCASE */}
        <section id="como-funciona" className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6 space-y-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
              Flujo de Turno Real
            </p>
            <h2 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-[#061B36] sm:text-3xl text-balance">
              Cada sector conectado sin duplicar comandas ni frenar el servicio
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Mesa, Salón, Cocina y Caja comparten el mismo estado sincronizado en vivo en todo el restaurante.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <article className="overflow-hidden rounded-2xl border border-[#DCE5F0] bg-white flex flex-col lg:col-span-7">
              <img
                src="/src/assets/images/showcase_waiter_service_1795403951240.jpg"
                alt="Mozo atendiendo mesa en salón con pedidos sincronizados"
                referrerPolicy="no-referrer"
                className="aspect-[16/10] w-full object-cover"
              />
              <div className="p-6 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-blue-800">
                  <QrCode className="h-4 w-4" />
                  <span>01 · Mesa QR, Cobro Autogestionado y App Mozos</span>
                </div>
                <h3 className="font-display text-xl font-extrabold text-[#061B36]">
                  Menos espera en salón y cobro directo en mesa
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  El comensal escanea el QR, consulta alérgenos o maridajes al Mozo IA, pide con
                  variantes y paga su parte o la cuenta completa vía Mercado Pago. Para mostrador o
                  mesas sin batería, el mozo toma pedidos manuales, traslada o une mesas desde su celular.
                </p>
              </div>
            </article>

            <article className="overflow-hidden rounded-2xl border border-[#DCE5F0] bg-white flex flex-col lg:col-span-5">
              <img
                src="/src/assets/images/showcase_kitchen_pass_1795403951079.jpg"
                alt="Cocina organizada con comandas digitales y pase ágil"
                referrerPolicy="no-referrer"
                className="aspect-[16/10] w-full object-cover"
              />
              <div className="p-6 space-y-2.5 flex-1 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-700">
                    <ChefHat className="h-4 w-4" />
                    <span>02 · Monitor de Cocina, Tickets y Caja Fiscal</span>
                  </div>
                  <h3 className="font-display text-xl font-extrabold text-[#061B36]">
                    Pase por sector y cierre de turno exacto
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600">
                    Cocina y Barra reciben comandas separadas en pantalla o impresoras térmicas de 58/80 mm.
                    Al cerrar, caja emite Factura A/B/C electrónica con cobro dividido y Libro IVA Ventas.
                  </p>
                </div>
              </div>
            </article>
          </div>

          {/* EDITORIAL NUMBERED CAPABILITIES */}
          <div id="capacidades" className="rounded-2xl border border-[#DCE5F0] bg-white p-6 sm:p-8">
            <div className="flex flex-col justify-between gap-3 border-b border-[#DCE5F0] pb-5 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                  Diferenciales Competitivos
                </p>
                <h3 className="mt-1 font-display text-xl font-extrabold text-[#061B36] sm:text-2xl">
                  Capacidades diseñadas para superar al POS tradicional
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                Todo nativo en el flujo, sin plugins externos ni comisiones ocultas.
              </p>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-x-6 gap-y-6 md:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  num: '01.',
                  icon: Zap,
                  title: 'Ofertas Flash en Vivo + Mesas Libres Ahora',
                  desc: 'Publicá promos relámpago con reloj y cupo limitado anti-merma en SIBERICA Go, Carta QR y Tienda Online, o dispará Flash Happy Hour automático por baja ocupación (Pro y Enterprise).',
                },
                {
                  num: '02.',
                  icon: PackageCheck,
                  title: 'Stock Simple por Unidad & Agotado en Vivo',
                  desc: 'Controlá bebidas, botellas, postres o platos por unidad con alerta de mínimo, descuento automático al vender y pausa en carta al llegar a 0.',
                },
                {
                  num: '03.',
                  icon: Star,
                  title: 'Reservas + Escudo Google Maps Unificados',
                  desc: 'Agenda de reservas con mapa de mesas, link público /reservar y encuesta 1–5★ que impulsa Google Maps o alerta al encargado ante 1–3★.',
                },
                {
                  num: '04.',
                  icon: CreditCard,
                  title: 'Checkout QR Dividido con Mercado Pago',
                  desc: 'El cliente divide por personas o ítems y paga desde su mesa; SIBERICA acredita el pedido automáticamente.',
                },
                {
                  num: '05.',
                  icon: TrendingUp,
                  title: 'Mozo IA + Indicadores de Gestión en Vivo',
                  desc: 'Sugerencias de postres y maridajes que suben el ticket promedio +8%, más KPIs diarios de ventas y caja desbloqueados desde el día uno.',
                },
                {
                  num: '06.',
                  icon: Truck,
                  title: 'Delivery Propio (/pedir) + Promos & WhatsApp $0',
                  desc: 'Eliminá el 25% de comisión con tu tienda directa /pedir, cupones, Happy Hour y botones WhatsApp gratis ($0 sin API paga).',
                },
                {
                  num: '07.',
                  icon: BrainCircuit,
                  title: 'SIBERICA Brain (Enterprise · Piloto Automático)',
                  desc: '4 pilares autónomos: mesas QR "Mirando carta" con auto-liberación, Escudo Anti-Colapso KDS, Escudo de Márgenes + Flash Anti-Merma y Bitácora con Deshacer en 1 clic.',
                  highlight: true,
                },
                {
                  num: '08.',
                  icon: Smartphone,
                  title: 'Pulso Móvil (/pulso) + Cierre por WhatsApp (Enterprise)',
                  desc: 'App en vivo para el celular del dueño (ventas vs. semana pasada, caja real, alertas y faltantes) + Resumen Nocturno en 30s por WhatsApp ($0) al finalizar el día desde Caja.',
                  highlight: true,
                },
              ].map((cap) => {
                const Icon = cap.icon;
                return (
                  <div
                    key={cap.num}
                    className={`space-y-2 border-t pt-4 ${
                      cap.highlight ? 'border-blue-600' : 'border-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-blue-700">
                      <span className="font-mono">
                        {cap.num} {cap.highlight ? '· ENTERPRISE' : ''}
                      </span>
                      <Icon className={`h-4 w-4 ${cap.highlight ? 'text-blue-700' : 'text-slate-400'}`} />
                    </div>
                    <h4 className="font-display text-base font-bold text-[#061B36]">
                      {cap.title}
                    </h4>
                    <p className="text-xs leading-relaxed text-slate-600">{cap.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ENTERPRISE SPOTLIGHT: SIBERICA BRAIN */}
          <div className="grid grid-cols-1 items-center gap-6 overflow-hidden rounded-2xl border border-[#0C284D] bg-[#061B36] text-white lg:grid-cols-12">
            <div className="p-6 sm:p-8 space-y-4 lg:col-span-7">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-sky-400">
                <BrainCircuit className="h-4 w-4" />
                <span>Exclusivo Plan Enterprise · Piloto Automático Operativo</span>
              </div>
              <h3 className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                SIBERICA Brain: el restaurante se autorregula solo
              </h3>
              <p className="text-sm leading-relaxed text-slate-300">
                Activalo en Modo Sugerencia o Piloto Automático desde su sección dedicada en Admin. Cada acción queda registrada en la Bitácora con botón para aprobar, pausar o deshacer en 1 clic.
              </p>
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2 text-xs">
                <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
                  <p className="font-bold text-sky-300">01 · Salón + QR Inteligente</p>
                  <p className="mt-1 text-slate-300">
                    Escaneo marca &quot;Mirando carta&quot;, confirma al pedir y auto-libera la mesa por timeout sin consumo.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
                  <p className="font-bold text-sky-300">02 · Escudo Anti-Colapso KDS</p>
                  <p className="mt-1 text-slate-300">
                    Ajusta la demora estimada en Carta QR y Tienda Online cuando sube la cola de comandas en cocina.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
                  <p className="font-bold text-sky-300">03 · Escudo Márgenes + Flash Anti-Merma</p>
                  <p className="mt-1 text-slate-300">
                    Detecta suba de costos de insumos y lanza Ofertas Flash autónomas cuidando tu margen mínimo protegido.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
                  <p className="font-bold text-sky-300">04 · Bitácora Auditable 1-Clic</p>
                  <p className="mt-1 text-slate-300">
                    Panel transparente con cada decisión, motivo real y reversión o pausa inmediata por pilar.
                  </p>
                </div>
              </div>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => selectPlanAndScroll('Enterprise')}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-sky-500 px-5 text-xs font-extrabold text-[#061B36] transition-colors hover:bg-sky-400"
                >
                  Probar Enterprise con SIBERICA Brain (14 días gratis)
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="h-full min-h-[260px] bg-[#0C284D] lg:col-span-5">
              <img
                src="/src/assets/images/siberica_brain_promo_1797360612972.jpg"
                alt="Salón gastronómico administrado automáticamente con SIBERICA Brain Enterprise"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </section>

        {/* PRICING & PLANS SECTION */}
        <section id="planes" className="border-y border-[#DCE5F0] bg-white py-14">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 space-y-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-xl">
                <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                  Suscripción Modular
                </p>
                <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#061B36] sm:text-3xl">
                  Planes pensados para cada tipo de local
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Empezá gratis para siempre con <strong>Starter Free ($0/mes, sin tarjeta)</strong> para tu carta QR y presencia en <strong>SIBERICA Go</strong>, o pasate a Pro / Enterprise para sumar Ofertas Flash en Vivo, Mozo IA, Stock y ARCA.
                </p>
              </div>

              <div className="inline-flex rounded-xl border border-[#DCE5F0] bg-[#F3F6FA] p-1 self-start">
                <button
                  type="button"
                  onClick={() => setBillingCycle('monthly')}
                  className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                    billingCycle === 'monthly'
                      ? 'bg-white text-[#061B36] shadow-xs'
                      : 'text-slate-600 hover:text-[#061B36]'
                  }`}
                >
                  Mensual
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('annual')}
                  className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                    billingCycle === 'annual'
                      ? 'bg-[#061B36] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#061B36]'
                  }`}
                >
                  Anual (2 meses sin cargo)
                </button>
              </div>
            </div>

            {plansError && <InlineErrorAlert message={plansError} />}

            {loadingPlans ? (
              <div className="rounded-2xl border border-[#DCE5F0] bg-[#F8FAFC] p-10 text-center text-sm text-slate-500">
                Cargando planes actualizados...
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                {plans.map((plan) => {
                  const isFreePlan = plan.monthlyPriceCents === 0;
                  const priceCents =
                    billingCycle === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;
                  const monthlyEquivalentCents =
                    billingCycle === 'annual'
                      ? Math.round(plan.annualPriceCents / 12)
                      : plan.monthlyPriceCents;
                  const enabledFeatures = PLAN_FEATURE_LABELS.filter(
                    (f) => plan.featuresJson[f.key],
                  );

                  return (
                    <article
                      key={plan.id}
                      className={`flex flex-col justify-between rounded-2xl border p-6 transition-shadow ${
                        plan.isFeatured
                          ? 'border-[#061B36] bg-[#061B36] text-white shadow-[0_18px_40px_-16px_rgba(11,17,27,0.4)]'
                          : isFreePlan
                            ? 'border-blue-300 bg-[#F8FBFF] text-[#061B36]'
                            : 'border-[#DCE5F0] bg-white text-[#061B36]'
                      }`}
                    >
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p
                              className={`text-[11px] font-bold uppercase tracking-wider ${
                                plan.isFeatured ? 'text-sky-400' : 'text-blue-700'
                              }`}
                            >
                              {plan.isFeatured
                                ? 'Recomendado · Se paga solo'
                                : isFreePlan
                                  ? 'Gratis para siempre · Sin tarjeta'
                                  : plan.targetAudience}
                            </p>
                            <h3 className="mt-1 font-display text-2xl font-extrabold">
                              {plan.name}
                            </h3>
                            <p
                              className={`mt-1 text-xs ${
                                plan.isFeatured ? 'text-slate-300' : 'text-slate-600'
                              }`}
                            >
                              {plan.tagline}
                            </p>
                          </div>
                        </div>

                        <div className="border-y border-current/10 py-4">
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono text-3xl font-extrabold tabular-nums">
                              {isFreePlan ? '$0' : formatARS(priceCents)}
                            </span>
                            <span
                              className={`text-xs ${
                                plan.isFeatured ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              / {isFreePlan ? 'mes para siempre' : billingCycle === 'annual' ? 'año' : 'mes'}
                            </span>
                          </div>
                          {isFreePlan ? (
                            <p className="mt-1 text-xs font-semibold text-blue-800">
                              Sin tarjeta de crédito · Incluye badge discreto SIBERICA Go
                            </p>
                          ) : billingCycle === 'annual' ? (
                            <p
                              className={`mt-1 font-mono text-xs tabular-nums ${
                                plan.isFeatured ? 'text-sky-300' : 'text-blue-800'
                              }`}
                            >
                              Equivale a {formatARS(monthlyEquivalentCents)} / mes · {plan.trialDays}{' '}
                              días de prueba
                            </p>
                          ) : (
                            <p
                              className={`mt-1 text-xs ${
                                plan.isFeatured ? 'text-sky-300' : 'text-blue-800'
                              }`}
                            >
                              {plan.trialDays} días de prueba gratis · Sin permanencia
                            </p>
                          )}
                        </div>

                        <div
                          className={`grid grid-cols-2 gap-2 text-xs font-mono tabular-nums ${
                            plan.isFeatured ? 'text-slate-200' : 'text-slate-700'
                          }`}
                        >
                          <div>
                            {plan.limitsJson.maxBranches}{' '}
                            {plan.limitsJson.maxBranches === 1 ? 'sucursal' : 'sucursales'}
                          </div>
                          <div>Hasta {plan.limitsJson.maxTables} mesas</div>
                          <div>Hasta {plan.limitsJson.maxProducts} platos</div>
                          <div>Hasta {plan.limitsJson.maxStaffUsers} usuarios</div>
                          <div className="col-span-2">
                            {plan.limitsJson.monthlyAiRequests > 0
                              ? `${plan.limitsJson.monthlyAiRequests} consultas IA / mes`
                              : isFreePlan
                                ? 'Badge discreto en QR · Sin IA'
                                : 'Sin módulo IA'}
                          </div>
                        </div>

                        {(plan.featuresJson.sibericaBrain ||
                          plan.featuresJson.executivePulse ||
                          plan.featuresJson.multiBranch ||
                          plan.featuresJson.flashOffers ||
                          isFreePlan) && (
                          <div
                            className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                              plan.isFeatured
                                ? 'border-sky-400/30 bg-white/5 text-slate-100'
                                : plan.featuresJson.sibericaBrain
                                  ? 'border-[#061B36] bg-[#061B36] text-white'
                                  : 'border-blue-200 bg-white text-[#061B36]'
                            }`}
                          >
                            <p
                              className={`text-[10px] font-extrabold uppercase tracking-wider ${
                                plan.isFeatured || plan.featuresJson.sibericaBrain
                                  ? 'text-sky-300'
                                  : 'text-blue-800'
                              }`}
                            >
                              {plan.featuresJson.sibericaBrain
                                ? 'Exclusivo de este plan'
                                : isFreePlan
                                  ? 'Qué incluye gratis'
                                  : 'Qué suma sobre Starter'}
                            </p>
                            {isFreePlan ? (
                              <p className="leading-relaxed text-slate-700">
                                Carta QR sin vencimiento · Presencia en SIBERICA Go (/go) · Caché local offline · Auditoría antifraude.
                              </p>
                            ) : plan.featuresJson.sibericaBrain ? (
                              <ul className="space-y-1 text-slate-100">
                                <li>
                                  <strong className="text-sky-300">SIBERICA Brain:</strong> Piloto automático 4 pilares (QR Mirando carta, Escudo KDS, Márgenes + Flash anti-merma, Bitácora 1-clic).
                                </li>
                                {plan.featuresJson.executivePulse && (
                                  <li>
                                    <strong className="text-sky-300">Pulso Móvil (/pulso):</strong> Tablero en vivo + Resumen nocturno WhatsApp ($0) al finalizar el día desde Caja.
                                  </li>
                                )}
                                {plan.featuresJson.multiBranch && (
                                  <li>
                                    <strong className="text-sky-300">Multi-Sucursal:</strong> Hasta {plan.limitsJson.maxBranches} sedes bajo una cuenta + todo Pro.
                                  </li>
                                )}
                              </ul>
                            ) : (
                              <p className="leading-relaxed text-slate-200">
                                Todo Starter Free + <strong className="text-white">Ofertas Flash en Vivo</strong>, Salón &amp; Mozos, Cocina KDS, ARCA A·B·C + NC, Checkout QR MP, Stock simple, Delivery 0%, Reservas + Escudo Maps y Mozo IA.
                              </p>
                            )}
                          </div>
                        )}

                        <div className="space-y-3 pt-2 text-xs">
                          {(
                            Array.from(
                              new Set(enabledFeatures.map((f) => f.category)),
                            ) as PlanFeatureCategory[]
                          ).map((category) => (
                            <div key={category} className="space-y-1.5">
                              <p
                                className={`text-[10px] font-bold uppercase tracking-wider ${
                                  plan.isFeatured ? 'text-sky-300' : 'text-blue-800'
                                }`}
                              >
                                {category}
                              </p>
                              <ul className="space-y-1.5">
                                {enabledFeatures
                                  .filter((f) => f.category === category)
                                  .map((feat) => (
                                    <li key={feat.key} className="flex items-start gap-2">
                                      <Check
                                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                          plan.isFeatured ? 'text-sky-400' : 'text-blue-700'
                                        }`}
                                      />
                                      <span>{feat.label}</span>
                                    </li>
                                  ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => selectPlanAndScroll(plan.code)}
                        className={`mt-6 min-h-[46px] w-full rounded-xl px-4 text-sm font-bold transition-colors ${
                          plan.isFeatured
                            ? 'bg-blue-600 text-white hover:bg-blue-700'
                            : 'bg-[#061B36] text-white hover:bg-slate-800'
                        }`}
                      >
                        {isFreePlan ? 'Empezar Gratis ($0)' : `Elegir ${plan.name}`}
                      </button>
                    </article>
                  );
                })}
              </div>
            )}

            <div className="rounded-2xl border border-[#DCE5F0] bg-[#F8FAFC] p-5 sm:p-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
                    Por qué lo barato o &quot;gratis&quot; atado a terminales te sale caro
                  </p>
                  <p className="text-sm font-bold text-[#061B36]">
                    Vendemos retorno de inversión: llená mesas, frená merma y cuidá Google Maps
                  </p>
                  <p className="text-xs text-slate-600 max-w-3xl">
                    Un sistema gratis que no te atrae clientes ni protege tus reseñas te cuesta ventas todos los días. Si el Mozo IA de SIBERICA vende apenas 1 postre o 1 trago extra por noche, o el escudo de feedback evita 2 malas reseñas al mes en Google Maps, SIBERICA Pro se paga solo más de 5 veces. Y si recién arrancás, nuestro Starter Free ($0) tampoco te cobra comisiones por venta.
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-3 text-center shrink-0">
                  <div className="rounded-xl border border-[#DCE5F0] bg-white px-3 py-2">
                    <p className="text-[10px] font-semibold text-slate-500">Apps Terminal Gratis</p>
                    <p className="font-mono text-xs font-bold text-slate-700">$0 + % por cobro</p>
                  </div>
                  <div className="rounded-xl border border-[#DCE5F0] bg-white px-3 py-2">
                    <p className="text-[10px] font-semibold text-slate-500">POS Tradicional</p>
                    <p className="font-mono text-xs font-bold text-slate-700">$69k–$135k</p>
                  </div>
                  {(() => {
                    const benchmarkPlan =
                      plans.find((p) => p.code === 'Pro') ||
                      plans.find((p) => p.isFeatured) ||
                      plans[0];
                    const benchmarkPriceCents = benchmarkPlan
                      ? billingCycle === 'annual'
                        ? Math.round(benchmarkPlan.annualPriceCents / 12)
                        : benchmarkPlan.monthlyPriceCents
                      : 5490000;
                    return (
                      <div className="rounded-xl border border-blue-700 bg-sky-50 px-3 py-2">
                        <p className="text-[10px] font-bold text-blue-800">
                          SIBERICA {benchmarkPlan?.name || 'Pro'}
                        </p>
                        <p className="font-mono text-xs font-extrabold text-blue-950">
                          {formatARS(benchmarkPriceCents)}
                        </p>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          </div>
        </section>

        <SaasRoiCalculator
          plans={plans}
          billingCycle={billingCycle}
          onSelectPlan={selectPlanAndScroll}
        />

        <SaasComparisonMatrix plans={plans} />

        <SaasOnboardingWizard
          plans={plans}
          billingCycle={billingCycle}
          onChangeBillingCycle={setBillingCycle}
          selectedPlanCode={selectedPlanCode}
          onChangeSelectedPlanCode={setSelectedPlanCode}
          step={step}
          onChangeStep={setStep}
          onAuthComplete={onAuthComplete}
        />

        {/* B2B LEAD / DEMO REQUEST */}
        <section id="contacto" className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6">
          <div className="rounded-2xl border border-[#DCE5F0] bg-white p-6 sm:p-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                Asesoramiento Comercial
              </p>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#061B36]">
                ¿Querés una demo guiada para tu equipo?
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                Si manejás varias sucursales, necesitás impresoras térmicas LAN o querés migrar tu
                carta actual, dejanos tus datos y coordinamos una prueba en vivo — o entrá ya mismo al
                local de muestra sin registrarte.
              </p>
              <button
                type="button"
                disabled={demoLoading}
                onClick={() => void handleStartLiveDemo()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-950 transition-colors hover:bg-emerald-100 disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5 fill-current text-emerald-700" />
                {demoLoading ? 'Cargando local de muestra...' : 'Entrar a la demo sin registro'}
              </button>
            </div>

            <form onSubmit={(e) => void handleLeadSubmit(e)} className="lg:col-span-7 space-y-3">
              {leadError && <InlineErrorAlert message={leadError} onClear={() => setLeadError(null)} />}
              {leadSuccess && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
                  {leadSuccess}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={leadRestaurant}
                  onChange={(e) => setLeadRestaurant(e.target.value)}
                  placeholder="Nombre del restaurante"
                  className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
                />
                <input
                  type="text"
                  required
                  value={leadContact}
                  onChange={(e) => setLeadContact(e.target.value)}
                  placeholder="Tu nombre y apellido"
                  className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  type="email"
                  required
                  value={leadEmail}
                  onChange={(e) => setLeadEmail(e.target.value)}
                  placeholder="Email comercial"
                  className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
                />
                <input
                  type="text"
                  value={leadPhone}
                  onChange={(e) => setLeadPhone(e.target.value)}
                  placeholder="WhatsApp / Teléfono"
                  className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
                />
                <input
                  type="text"
                  value={leadCity}
                  onChange={(e) => setLeadCity(e.target.value)}
                  placeholder="Ciudad"
                  className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select
                  value={leadPlanInterest}
                  onChange={(e) => setLeadPlanInterest(e.target.value)}
                  className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.code}>
                      Interés: Plan {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={leadTablesEst}
                  onChange={(e) => setLeadTablesEst(e.target.value)}
                  placeholder="Cantidad estimada de mesas"
                  className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </div>

              <textarea
                rows={2}
                value={leadNotes}
                onChange={(e) => setLeadNotes(e.target.value)}
                placeholder="Contanos cuántas sucursales o necesidades operativas tenés..."
                className="w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-blue-700 focus:bg-white focus:outline-none"
              />

              <button
                type="submit"
                disabled={leadSubmitting}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#061B36] px-5 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {leadSubmitting ? 'Enviando consulta...' : 'Solicitar Demo Personalizada'}
              </button>
            </form>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#DCE5F0] bg-white py-6 text-center text-xs text-slate-500">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-center gap-3 px-4">
          <SibericaLogo variant="light" size="sm" />
          <span>· Gestión Gastronómica Integral · Versión v{systemVersion} ·</span>
          <a href="/admin" className="font-semibold text-[#061B36] hover:underline">
            Acceso Staff
          </a>
          <span>·</span>
          <a href="/" className="font-semibold text-blue-700 hover:underline">
            Portal de Apps
          </a>
          <span>·</span>
          <a href="/privacidad" className="font-semibold text-slate-600 hover:text-blue-700 hover:underline">
            Política de Privacidad
          </a>
          <span>·</span>
          <a href="/terminos" className="font-semibold text-slate-600 hover:text-blue-700 hover:underline">
            Términos y Condiciones
          </a>
        </div>
      </footer>
    </div>
  );
}
