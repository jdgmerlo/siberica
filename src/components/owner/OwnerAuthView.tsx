import {
  ArrowLeft,
  BookmarkCheck,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { FormEvent } from 'react';
import type { OwnerAuthStatus } from '../../types.ts';
import { InlineErrorAlert } from '../ErrorReporterProvider.tsx';
import { PWAInstallButton } from '../PWAInstallButton.tsx';
import { SibericaLogo } from '../SibericaLogo.tsx';

export interface OwnerAuthViewProps {
  authStatus: OwnerAuthStatus | null;
  authEmail: string;
  setAuthEmail: (v: string) => void;
  authPassword: string;
  setAuthPassword: (v: string) => void;
  authConfirmPassword: string;
  setAuthConfirmPassword: (v: string) => void;
  showAuthPassword: boolean;
  setShowAuthPassword: (updater: (prev: boolean) => boolean) => void;
  rememberOwner: boolean;
  setRememberOwner: (v: boolean) => void;
  hasSavedOwner: boolean;
  onForgetSavedOwner: () => void;
  authSubmitting: boolean;
  authError: string | null;
  onClearAuthError: () => void;
  onSubmit: (e: FormEvent) => void;
}

export function OwnerAuthView({
  authStatus,
  authEmail,
  setAuthEmail,
  authPassword,
  setAuthPassword,
  authConfirmPassword,
  setAuthConfirmPassword,
  showAuthPassword,
  setShowAuthPassword,
  rememberOwner,
  setRememberOwner,
  hasSavedOwner,
  onForgetSavedOwner,
  authSubmitting,
  authError,
  onClearAuthError,
  onSubmit,
}: OwnerAuthViewProps) {
  const isInitialSetup = authStatus && !authStatus.configured;

  return (
    <div className="min-h-screen bg-[#F3F6FA] lg:grid lg:grid-cols-12">
      <aside className="relative hidden overflow-hidden bg-[#061B36] p-10 text-white lg:col-span-5 lg:flex lg:flex-col lg:justify-between xl:p-12">
        <img
          src="/src/assets/images/hero_restaurant_dining_1795403950356.jpg"
          alt="Consola Global Owner SIBERICA"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-20"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#061B36] via-[#061B36]/85 to-[#061B36]/70" />
        <div className="relative z-10 flex items-center justify-between">
          <a href="/" className="whitespace-nowrap shrink-0">
            <SibericaLogo variant="dark" size="md" moduleLabel="Owner" />
          </a>
          <a href="/saas" className="text-xs font-semibold text-slate-300 hover:text-white">
            Web Comercial
          </a>
        </div>
        <div className="relative z-10 max-w-md space-y-5">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-400">
            Control Central SaaS B2B
          </p>
          <h2 className="font-display text-3xl font-extrabold leading-[1.12] text-white text-balance">
            Goberná restaurantes, planes modulares, suscripciones e IA global.
          </h2>
          <p className="text-sm leading-relaxed text-slate-300">
            Aprobá cambios de plan, editá precios y cuotas por nivel, monitoreá la facturación
            recurrente y atendé reportes de fallos en tiempo real.
          </p>
        </div>
        <p className="relative z-10 text-xs text-slate-400">
          SIBERICA · Infraestructura Central para Restaurantes
        </p>
      </aside>

      <main className="flex min-h-screen flex-col justify-between p-4 sm:p-8 lg:col-span-7">
        <div className="mx-auto flex w-full max-w-md items-center justify-between">
          <a
            href="/"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-slate-600 hover:bg-white hover:text-[#061B36]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Portal SIBERICA
          </a>
          <PWAInstallButton compact />
        </div>

        <div className="mx-auto my-6 w-full max-w-md rounded-2xl border border-[#DCE5F0] bg-white p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-700">
            {isInitialSetup ? <ShieldCheck className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            <span>{isInitialSetup ? 'Configuración Inicial' : 'Superadmin SaaS'}</span>
          </div>
          <h1 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-[#061B36]">
            {isInitialSetup ? 'Configurar Acceso Owner SaaS' : 'Consola Owner SaaS Global'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {isInitialSetup
              ? 'Todavía no existe un usuario Owner global configurado. Creá la cuenta maestra única para administrar restaurantes y reportes de fallos.'
              : 'Ingresá con tus credenciales de Owner global para administrar restaurantes, accesos y reportes de errores.'}
          </p>

          {hasSavedOwner && !isInitialSetup && (
            <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-blue-700/30 bg-sky-50/70 px-3.5 py-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-blue-900 truncate">
                <BookmarkCheck className="h-4 w-4 shrink-0 text-blue-700" />
                <span className="truncate">Correo recordado: {authEmail}</span>
              </span>
              <button
                type="button"
                onClick={onForgetSavedOwner}
                title="Quitar correo recordado"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {authError && (
            <div className="mt-4">
              <InlineErrorAlert message={authError} onClear={onClearAuthError} />
            </div>
          )}

          <form onSubmit={onSubmit} className="mt-5 space-y-3.5">
            <label className="block text-xs font-semibold text-slate-700">
              Correo del Owner
              <input
                type="email"
                name="email"
                autoComplete="username"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="owner@tusiberica.com"
                className="mt-1.5 w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              Contraseña (mínimo 6 caracteres)
              <div className="relative mt-1.5">
                <input
                  type={showAuthPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  required
                  minLength={6}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 pr-10 text-sm text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAuthPassword((p) => !p)}
                  aria-label={showAuthPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  {showAuthPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            {isInitialSetup && (
              <label className="block text-xs font-semibold text-slate-700">
                Confirmar contraseña
                <input
                  type="password"
                  required
                  minLength={6}
                  value={authConfirmPassword}
                  onChange={(e) => setAuthConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>
            )}

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-medium text-slate-700 select-none hover:bg-slate-100/70">
              <input
                type="checkbox"
                checked={rememberOwner}
                onChange={(e) => setRememberOwner(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
              />
              <span>Recordar mi correo en este dispositivo</span>
            </label>

            <button
              type="submit"
              disabled={authSubmitting || authStatus === null}
              className="min-h-[46px] w-full rounded-xl bg-[#061B36] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
            >
              {authSubmitting
                ? 'Verificando...'
                : isInitialSetup
                  ? 'Crear Cuenta Owner y Entrar'
                  : 'Ingresar a Consola Global'}
            </button>
          </form>
        </div>

        <p className="text-center text-xs text-slate-400">
          Acceso protegido con cifrado de sesión y claves de alta seguridad.
        </p>
      </main>
    </div>
  );
}
