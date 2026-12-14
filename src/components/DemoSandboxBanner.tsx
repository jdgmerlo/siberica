import { ChefHat, LayoutDashboard, QrCode, Sparkles, UtensilsCrossed } from 'lucide-react';

export const DEMO_SANDBOX_SLUG = 'siberica-demo-live';

interface DemoSandboxBannerProps {
  tenantId: number;
  tenantSlug?: string | null;
  activeApp: 'waiter' | 'kitchen' | 'admin';
  demoQrToken?: string | null;
  darkSurface?: boolean;
}

export function DemoSandboxBanner({
  tenantId,
  tenantSlug,
  activeApp,
  demoQrToken,
  darkSurface = false,
}: DemoSandboxBannerProps) {
  if (!tenantSlug || tenantSlug.toLowerCase() !== DEMO_SANDBOX_SLUG) {
    return null;
  }

  const baseBg = darkSurface
    ? 'border-b border-sky-500/30 bg-[#081F3D] text-slate-100'
    : 'border-b border-blue-200 bg-[#EAF2FF] text-[#061B36]';

  const linkClass = (current: boolean) => {
    if (current) {
      return darkSurface
        ? 'inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white'
        : 'inline-flex items-center gap-1.5 rounded-lg bg-[#061B36] px-2.5 py-1.5 text-[11px] font-bold text-white';
    }
    return darkSurface
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/10'
      : 'inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#061B36] hover:bg-blue-50';
  };

  return (
    <div className={baseBg}>
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
        <div className="flex items-center gap-2 text-xs">
          <Sparkles className={`h-3.5 w-3.5 shrink-0 ${darkSurface ? 'text-sky-400' : 'text-blue-700'}`} />
          <span className="font-bold">Demo en Vivo · Bistró Palermo</span>
          <span className={`hidden md:inline ${darkSurface ? 'text-slate-300' : 'text-slate-600'}`}>
            Cambiá de pantalla en 1 clic para probar todo el circuito sin registro:
          </span>
        </div>

        <nav aria-label="Pantallas de la demo" className="flex flex-wrap items-center gap-1.5">
          <a href={`/waiter?tenantId=${tenantId}`} className={linkClass(activeApp === 'waiter')}>
            <UtensilsCrossed className="h-3.5 w-3.5" />
            Salón &amp; Mozos
          </a>
          <a href={`/kitchen?tenantId=${tenantId}`} className={linkClass(activeApp === 'kitchen')}>
            <ChefHat className="h-3.5 w-3.5" />
            Cocina KDS
          </a>
          <a href={`/admin?tenantId=${tenantId}`} className={linkClass(activeApp === 'admin')}>
            <LayoutDashboard className="h-3.5 w-3.5" />
            Caja &amp; Admin
          </a>
          {demoQrToken && (
            <a
              href={`/qr/${encodeURIComponent(demoQrToken)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass(false)}
            >
              <QrCode className="h-3.5 w-3.5" />
              Carta QR (Mesa 1)
            </a>
          )}
          <a
            href="/saas#registro"
            className="inline-flex items-center rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-blue-700"
          >
            Crear mi local gratis
          </a>
        </nav>
      </div>
    </div>
  );
}
