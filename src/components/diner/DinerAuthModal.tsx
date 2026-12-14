import { CheckCircle2, Lock, Mail, User, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

interface DinerAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'login' | 'register';
  googleEnabled: boolean;
  authBusy: boolean;
  authError: string | null;
  contextHint?: string | null;
  onClearError: () => void;
  onLogin: (email: string, password: string) => Promise<unknown>;
  onRegister: (displayName: string, email: string, password: string) => Promise<unknown>;
  onLoginWithGoogle: () => Promise<unknown>;
}

export function DinerAuthModal({
  isOpen,
  onClose,
  initialMode = 'login',
  googleEnabled,
  authBusy,
  authError,
  contextHint,
  onClearError,
  onLogin,
  onRegister,
  onLoginWithGoogle,
}: DinerAuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      onClearError();
    }
  }, [isOpen, initialMode, onClearError]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onClearError();
    try {
      if (mode === 'register') {
        await onRegister(displayName.trim(), email.trim(), password);
      } else {
        await onLogin(email.trim(), password);
      }
      setPassword('');
      onClose();
    } catch {
      // authError state is handled by useDinerSession
    }
  };

  const handleGoogleClick = async () => {
    onClearError();
    try {
      await onLoginWithGoogle();
      onClose();
    } catch {
      // authError state is handled by useDinerSession
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#061B36]/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#DCE5F0] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
              Cuenta de Comensal · SIBERICA
            </p>
            <h2 className="font-display text-lg font-extrabold text-[#061B36]">
              {mode === 'login' ? 'Ingresá a tu cuenta' : 'Creá tu cuenta gratis'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana de acceso"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DCE5F0] text-slate-600 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {contextHint && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-medium text-blue-950">
              {contextHint}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#DCE5F0] bg-[#F3F6FA] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                onClearError();
              }}
              className={`min-h-[40px] rounded-lg px-3 text-xs font-bold whitespace-nowrap transition-colors ${
                mode === 'login'
                  ? 'bg-white text-[#061B36] shadow-xs'
                  : 'text-slate-600 hover:text-[#061B36]'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                onClearError();
              }}
              className={`min-h-[40px] rounded-lg px-3 text-xs font-bold whitespace-nowrap transition-colors ${
                mode === 'register'
                  ? 'bg-white text-[#061B36] shadow-xs'
                  : 'text-slate-600 hover:text-[#061B36]'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          {googleEnabled && (
            <>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleGoogleClick()}
                className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#DCE5F0] bg-white px-4 text-sm font-bold text-[#061B36] shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Continuar con Google</span>
              </button>

              <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <span className="h-px flex-1 bg-slate-200" />
                <span>o con tu correo</span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>
            </>
          )}

          {authError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
              {authError}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            {mode === 'register' && (
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Nombre o apodo</span>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ej: Sofía Méndez"
                    className="min-h-[44px] w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] pl-9 pr-3 text-sm text-[#061B36] focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </div>
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">Correo electrónico</span>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@correo.com"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] pl-9 pr-3 text-sm text-[#061B36] focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </div>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">
                Contraseña {mode === 'register' ? '(mínimo 8 caracteres)' : ''}
              </span>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] pl-9 pr-3 text-sm text-[#061B36] focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </div>
            </label>

            <button
              type="submit"
              disabled={authBusy}
              className="mt-1 inline-flex min-h-[46px] w-full items-center justify-center rounded-xl bg-[#061B36] px-4 text-sm font-extrabold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
            >
              {authBusy
                ? 'Validando...'
                : mode === 'register'
                  ? 'Crear cuenta y guardar mis favoritos'
                  : 'Ingresar a SIBERICA'}
            </button>
          </form>

          <p className="flex items-start gap-2 rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-[11px] leading-relaxed text-slate-600">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span>
              Tu sesión queda activa en este dispositivo hasta que decidas cerrar sesión,
              sincronizando tus locales, platos favoritos y recomendaciones.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
