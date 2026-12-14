import { ArrowLeft, Eye, EyeOff, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { SibericaLogo } from '../SibericaLogo.tsx';

interface SibericaGoAuthGateProps {
  googleEnabled: boolean;
  authBusy: boolean;
  authError: string | null;
  hasPendingRecommendation: boolean;
  onClearError: () => void;
  onLogin: (email: string, password: string) => Promise<unknown>;
  onRegister: (displayName: string, email: string, password: string) => Promise<unknown>;
  onLoginWithGoogle: () => Promise<unknown>;
}

export function SibericaGoAuthGate({
  googleEnabled,
  authBusy,
  authError,
  hasPendingRecommendation,
  onClearError,
  onLogin,
  onRegister,
  onLoginWithGoogle,
}: SibericaGoAuthGateProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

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
    } catch {
      // authError is set by useDinerSession
    }
  };

  const handleGoogleClick = async () => {
    onClearError();
    try {
      await onLoginWithGoogle();
    } catch {
      // authError is set by useDinerSession
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#F6F8FB] text-[#061B36] flex flex-col">
      <header className="px-4 pt-3 pb-1">
        <a
          href="/"
          aria-label="Volver al inicio"
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-[#061B36]"
        >
          <ArrowLeft className="h-5 w-5" />
        </a>
      </header>

      <main className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center px-5 pb-10 pt-2">
        <div className="mb-6 flex flex-col items-center text-center gap-2">
          <SibericaLogo variant="light" size="lg" moduleLabel="Go" />
          {mode === 'register' && (
            <h1 className="font-display text-lg font-extrabold tracking-tight text-[#061B36]">
              Crear cuenta
            </h1>
          )}
        </div>

        <div className="w-full rounded-3xl border border-[#DCE5F0] bg-white p-5 shadow-sm sm:p-6 space-y-4">
          {hasPendingRecommendation && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-950">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-700" />
              <span>Entrá para ver la recomendación.</span>
            </div>
          )}

          {googleEnabled && (
            <>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleGoogleClick()}
                className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#DCE5F0] bg-white px-4 text-sm font-bold text-[#061B36] transition-colors hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60"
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

              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="h-px flex-1 bg-slate-200" />
                <span>o</span>
                <span className="h-px flex-1 bg-slate-200" />
              </div>
            </>
          )}

          {authError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800"
            >
              {authError}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {mode === 'register' && (
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Nombre</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Tu nombre"
                  className="min-h-[48px] w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 text-base text-[#061B36] focus:border-[#0066E6] focus:bg-white focus:outline-none sm:text-sm"
                />
              </label>
            )}

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Correo</span>
              <input
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                className="min-h-[48px] w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 text-base text-[#061B36] focus:border-[#0066E6] focus:bg-white focus:outline-none sm:text-sm"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Contraseña{mode === 'register' ? ' (mín. 8 caracteres)' : ''}
              </span>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[48px] w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] pl-3.5 pr-12 text-base text-[#061B36] focus:border-[#0066E6] focus:bg-white focus:outline-none sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  className="absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/60"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              disabled={authBusy}
              className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#061B36] px-4 text-sm font-bold text-white transition-colors hover:bg-slate-800 active:scale-[0.99] disabled:opacity-60"
            >
              {authBusy ? 'Validando...' : mode === 'register' ? 'Crear cuenta' : 'Entrar'}
            </button>
          </form>

          <div className="pt-1 text-center">
            <button
              type="button"
              onClick={() => {
                setMode((prev) => (prev === 'login' ? 'register' : 'login'));
                onClearError();
              }}
              className="inline-flex min-h-[44px] items-center justify-center px-3 text-xs font-semibold text-slate-600 hover:text-[#061B36]"
            >
              {mode === 'login' ? '¿No tenés cuenta? Crear cuenta' : '¿Ya tenés cuenta? Entrar'}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
