import { Download, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        {compact ? 'Instalar' : 'Instalar App'}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Smartphone className="h-3.5 w-3.5 text-blue-700" />
          Instalar en iPhone
        </button>

        {showIOSGuide &&
          typeof document !== 'undefined' &&
          createPortal(
            <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="my-auto w-full max-w-sm rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xl">
                <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                  Instalar SIBERICA en iOS
                </h3>
                <ol className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-600">
                  <li>
                    1. Tocá el botón <strong className="text-slate-900">Compartir</strong> en la barra inferior de Safari.
                  </li>
                  <li>
                    2. Deslizá y elegí <strong className="text-slate-900">Agregar a inicio</strong> para instalarla como app.
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-5 w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                >
                  Entendido
                </button>
              </div>
            </div>,
            document.body,
          )}
      </>
    );
  }

  return null;
}
