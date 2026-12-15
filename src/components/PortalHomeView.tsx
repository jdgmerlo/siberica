import { ChefHat, Compass, ConciergeBell, ExternalLink, QrCode, Smartphone, Store } from 'lucide-react';
import { useState } from 'react';
import { OfflineIndicator } from './OfflineIndicator.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { SibericaLogo } from './SibericaLogo.tsx';

interface PortalHomeViewProps {
  systemVersion: string;
}

export function PortalHomeView({ systemVersion }: PortalHomeViewProps) {
  const [quickQrInput, setQuickQrInput] = useState('');

  const apps = [
    {
      index: '01',
      title: 'Admin Restaurante, Caja & Brain',
      path: '/admin',
      role: 'Gerencia · POS, ARCA & Brain',
      description:
        'Carta digital, stock por unidad, Ofertas Flash en Vivo, facturación electrónica AFIP/ARCA y SIBERICA Brain (Piloto Automático Enterprise).',
      icon: Store,
      accent: 'bg-slate-100 text-[#061B36] border border-[#DCE5F0]',
    },
    {
      index: '02',
      title: 'App Mozos & Salón',
      path: '/waiter',
      role: 'Salón · Móvil First',
      description:
        'Control táctil de pedidos, mapa de mesas (incluye estado "Mirando carta"), llamados de comensales, pedidos manuales y mostrador.',
      icon: ConciergeBell,
      accent: 'bg-sky-50 text-blue-800 border border-sky-200',
    },
    {
      index: '03',
      title: 'Monitor Cocina y Barra',
      path: '/kitchen',
      role: 'Cocina & Barra · Comandas',
      description:
        'Pantalla oscura de alto contraste para cocina y barra: cola de comandas con cronómetro, alertas, demora dinámica e impresión térmica.',
      icon: ChefHat,
      accent: 'bg-amber-50 text-amber-800 border border-amber-200',
    },
    {
      index: '04',
      title: 'Carta Digital QR (Comensal)',
      path: '/qr',
      role: 'Comensal · Mesa',
      description:
        'Experiencia móvil por mesa con Ofertas Flash en vivo, Mozo IA, pago autogestionado Mercado Pago y encuesta Google Maps.',
      icon: QrCode,
      accent: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    },
    {
      index: '05',
      title: 'SIBERICA Go (Radar Local)',
      path: '/go',
      role: 'Público · Sin Login · Radar GPS',
      description:
        'Vidriera opcional de locales abiertos con Ofertas Flash en vivo, horarios, mesas libres, reserva online en 1 clic y mapa OpenStreetMap.',
      icon: Compass,
      accent: 'bg-amber-500 text-[#061B36]',
    },
    {
      index: '06',
      title: 'Pulso Móvil Ejecutivo (/pulso)',
      path: '/pulso',
      role: 'Plan Enterprise · App instalable en celular',
      description:
        'Tablero móvil en vivo para el dueño: ventas vs. semana pasada, plata real en caja, alertas antifraude, faltantes y Resumen Nocturno WhatsApp.',
      icon: Smartphone,
      accent: 'bg-[#061B36] text-sky-300 border border-[#0C284D]',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex flex-col">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#061B36]/95 text-white backdrop-blur-md">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-6 px-4 py-3.5 sm:px-6">
          <a href="/" className="whitespace-nowrap shrink-0">
            <SibericaLogo variant="dark" size="md" />
          </a>

          <nav className="hidden items-center gap-6 md:flex">
            <a
              href="/admin"
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-slate-300 transition-colors hover:text-white"
            >
              Admin
            </a>
            <a
              href="/waiter"
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-slate-300 transition-colors hover:text-white"
            >
              Mozos
            </a>
            <a
              href="/kitchen"
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-slate-300 transition-colors hover:text-white"
            >
              Cocina
            </a>
            <a
              href="/qr"
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-slate-300 transition-colors hover:text-white"
            >
              Carta QR
            </a>
            <a
              href="/pulso"
              className="whitespace-nowrap shrink-0 text-xs font-semibold text-sky-300 transition-colors hover:text-white"
            >
              Pulso
            </a>
            <a
              href="/go"
              className="whitespace-nowrap shrink-0 text-xs font-bold text-amber-300 transition-colors hover:text-amber-200"
            >
              SIBERICA Go
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <a
              href="/admin"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              Ingresar al Local
            </a>
          </div>
        </div>
      </header>

      <section className="border-b border-white/10 bg-[#061B36] text-white">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-stretch gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:py-14">
          <div className="flex flex-col justify-center space-y-5 lg:col-span-6">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-400">
              Operación Gastronómica · Argentina
            </p>
            <h1 className="font-display text-3xl font-extrabold leading-[1.08] tracking-tight text-white text-balance sm:text-4xl lg:text-5xl">
              Tu restaurante conectado en tiempo real desde cada puesto de trabajo.
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
              Ingresá directamente a Administración y Caja, App de Mozos, Monitor de Cocina o Carta
              QR para comensales desde una única terminal sincronizada.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="/admin"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
              >
                <Store className="h-4 w-4" />
                Abrir Admin &amp; Caja
              </a>
              <a
                href="#modulos"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/10 whitespace-nowrap"
              >
                Ver Aplicaciones Operativas
              </a>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[240px] overflow-hidden rounded-2xl border border-white/10 bg-[#0C284D]">
              <img
                src="/src/assets/images/hero_restaurant_dining_1795403950356.jpg"
                alt="Salón gastronómico operando con SIBERICA"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover lg:h-full"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#061B36]/85 via-[#061B36]/20 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 p-5 text-xs">
                <span className="font-semibold text-white">
                  6 aplicaciones dedicadas · Web + App instalable
                </span>
                <span className="font-mono text-sky-300 tabular-nums">
                  Sincronización en tiempo real
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <main id="modulos" className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-10 sm:px-6 space-y-8">
        <div className="flex flex-col justify-between gap-3 border-b border-[#DCE5F0] pb-5 sm:flex-row sm:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
              Ecosistema Operativo del Local
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#061B36] sm:text-3xl">
              Aplicaciones Independientes por Rol
            </h2>
          </div>
          <p className="font-mono text-xs text-slate-500 whitespace-nowrap">
            Acceso directo · Multi-sucursal
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {apps.map((app) => {
            const Icon = app.icon;
            return (
              <a
                key={app.path}
                href={app.path}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col justify-between rounded-2xl border border-[#DCE5F0] bg-white p-6 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#061B36]/40 hover:shadow-[0_10px_28px_-12px_rgba(11,17,27,0.16)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-xl transition-transform duration-150 group-hover:scale-[1.03] ${app.accent}`}
                    >
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <span className="font-mono text-xs font-semibold text-slate-400 group-hover:text-blue-700">
                      {app.index} · {app.path}
                    </span>
                  </div>
                  <p className="mt-4 text-xs font-medium text-slate-500">{app.role}</p>
                  <h3 className="mt-1 font-display text-lg font-bold tracking-tight text-[#061B36]">
                    {app.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {app.description}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3.5 text-xs font-bold text-blue-700">
                  <span>Abrir módulo</span>
                  <ExternalLink className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </a>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const tok = quickQrInput.trim();
            if (!tok) return;
            window.location.assign(`/qr/${encodeURIComponent(tok)}`);
          }}
          className="flex flex-col gap-4 rounded-2xl border border-[#DCE5F0] bg-white p-5 sm:flex-row sm:items-center sm:p-6"
        >
          <div className="flex items-center gap-3.5 flex-1 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#061B36] text-white">
              <QrCode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-[#061B36]">
                Acceso directo a mesa por token QR
              </h3>
              <p className="text-xs text-slate-500">
                Ingresá el token generado en Admin Restaurante para abrir{' '}
                <code className="font-mono text-slate-700">/qr/&lt;token&gt;</code>.
              </p>
            </div>
          </div>
          <div className="flex gap-2 sm:w-96">
            <input
              type="text"
              value={quickQrInput}
              onChange={(e) => setQuickQrInput(e.target.value)}
              placeholder="Ej: qr-1-m-01-a1b2c3"
              className="min-w-0 flex-1 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-xs text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[42px] rounded-xl bg-[#061B36] px-5 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              Abrir Mesa
            </button>
          </div>
        </form>
      </main>

      <footer className="border-t border-[#DCE5F0] bg-white py-5 text-center text-xs text-slate-500 flex flex-wrap items-center justify-center gap-3 px-4">
        <span>
          SIBERICA · Plataforma Gastronómica Integral · Versión{' '}
          <span className="font-mono font-semibold text-slate-700">v{systemVersion}</span>
        </span>
        <span className="text-slate-300">·</span>
        <span className="text-slate-500">Manuales de Usuario:</span>
        <a
          href="/Manual_Usuario_SIBERICA_Starter.html"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-blue-700 hover:underline"
        >
          Starter Free
        </a>
        <a
          href="/Manual_Usuario_SIBERICA_Pro.html"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-blue-700 hover:underline"
        >
          Pro
        </a>
        <a
          href="/Manual_Usuario_SIBERICA_Enterprise.html"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-blue-700 hover:underline"
        >
          Enterprise
        </a>
        <span className="text-slate-300">·</span>
        <a href="/privacidad" className="font-semibold text-slate-600 hover:text-blue-700 hover:underline">
          Política de Privacidad
        </a>
        <a href="/terminos" className="font-semibold text-slate-600 hover:text-blue-700 hover:underline">
          Términos y Condiciones
        </a>
      </footer>
      <OfflineIndicator />
    </div>
  );
}
