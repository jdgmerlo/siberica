import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Play,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AuthUserSummary, MembershipSummary } from '../types.ts';
import {
  loadSavedStaffAccounts,
  removeSavedStaffAccount,
  saveStaffAccount,
  type SavedLoginAccount,
} from '../utils/savedLogin.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { SibericaLogo } from './SibericaLogo.tsx';

interface RestaurantLoginGateProps {
  title: string;
  subtitle: string;
  onLogin: (email: string, password: string) => Promise<void>;
  onDemoEntered?: (payload: {
    token: string;
    user: AuthUserSummary;
    memberships: MembershipSummary[];
    tenantId: number;
  }) => void;
  errorMessage?: string | null;
}

export function RestaurantLoginGate({
  title,
  subtitle,
  onLogin,
  onDemoEntered,
  errorMessage,
}: RestaurantLoginGateProps) {
  const [savedAccounts, setSavedAccounts] = useState<SavedLoginAccount[]>(() =>
    loadSavedStaffAccounts(),
  );
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState(() => loadSavedStaffAccounts()[0]?.email || '');
  const [password, setPassword] = useState('');
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberAccount, setRememberAccount] = useState(() => loadSavedStaffAccounts().length > 0);
  const [submitting, setSubmitting] = useState(false);

  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [sendingResetCode, setSendingResetCode] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  useEffect(() => {
    const accounts = loadSavedStaffAccounts();
    setSavedAccounts(accounts);
  }, []);

  const handleEnterLiveDemo = async () => {
    setDemoError(null);
    setDemoLoading(true);
    try {
      const res = await fetch('/api/public/demo-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'SIBERICA' },
      });
      const data = await res.json();
      if (!res.ok || !data?.token || !data?.user || !data?.tenant?.id) {
        throw new Error(data?.error || 'No se pudo iniciar la demo en vivo.');
      }
      if (onDemoEntered) {
        onDemoEntered({
          token: data.token,
          user: data.user,
          memberships: data.memberships || [],
          tenantId: Number(data.tenant.id),
        });
      } else {
        window.location.assign(`${window.location.pathname}?tenantId=${data.tenant.id}`);
      }
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'No se pudo iniciar la demo.');
    } finally {
      setDemoLoading(false);
    }
  };

  const performLogin = async (targetEmail: string, targetPassword: string, shouldSave: boolean) => {
    setSubmitting(true);
    setResetSuccess(null);
    try {
      await onLogin(targetEmail.trim(), targetPassword);
      if (shouldSave) {
        setSavedAccounts(saveStaffAccount(targetEmail.trim(), title));
      } else {
        setSavedAccounts(removeSavedStaffAccount(targetEmail.trim()));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    await performLogin(email, password, rememberAccount);
  };

  const handleSelectSavedAccount = (account: SavedLoginAccount) => {
    if (email.trim().toLowerCase() !== account.email) {
      setPassword('');
    }
    setEmail(account.email);
    setRememberAccount(true);
    setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 0);
  };

  const handleForgetAccount = (targetEmail: string) => {
    const next = removeSavedStaffAccount(targetEmail);
    setSavedAccounts(next);
    if (email.trim().toLowerCase() === targetEmail) {
      setEmail(next[0]?.email || '');
      setPassword('');
    }
  };

  const handleRequestResetCode = async () => {
    setResetError(null);
    setResetSuccess(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setResetError('Ingresá tu correo electrónico para enviarte el código de recuperación.');
      return;
    }
    setSendingResetCode(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo solicitar el código de recuperación.');
      }
      setResetSuccess(
        data.message ||
          'Si el correo pertenece a una cuenta activa, te enviamos un código de recuperación válido por 15 minutos.',
      );
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Error solicitando el código de recuperación.',
      );
    } finally {
      setSendingResetCode(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetSuccess(null);
    if (newPassword.length < 6) {
      setResetError('La nueva contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('Las contraseñas nuevas no coinciden.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          code: resetCode.trim().toUpperCase(),
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo restablecer la contraseña.');
      }
      if (savedAccounts.some((a) => a.email === email.trim().toLowerCase())) {
        setSavedAccounts(saveStaffAccount(email.trim(), title));
      }
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
      setPassword('');
      setResetSuccess('Contraseña restablecida correctamente. Ya podés ingresar con tu nueva clave.');
      setMode('login');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Error restableciendo contraseña.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F6FA] lg:grid lg:grid-cols-12">
      {/* LEFT BRAND & HOSPITALITY PANEL */}
      <aside className="relative hidden overflow-hidden bg-[#061B36] p-10 text-white lg:col-span-5 lg:flex lg:flex-col lg:justify-between xl:p-12">
        <img
          src="/src/assets/images/hero_restaurant_dining_1795403950356.jpg"
          alt="Salón gastronómico SIBERICA"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-25"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#061B36] via-[#061B36]/85 to-[#061B36]/70" />

        <div className="relative z-10 flex items-center justify-between">
          <a
            href="/"
            className="whitespace-nowrap shrink-0"
          >
            <SibericaLogo variant="dark" size="md" />
          </a>
          <a
            href="/saas"
            className="text-xs font-semibold text-slate-300 transition-colors hover:text-white whitespace-nowrap"
          >
            Ver Planes
          </a>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-400">
            Plataforma Gastronómica Integral
          </p>
          <h2 className="font-display text-3xl font-extrabold leading-[1.12] tracking-tight text-white text-balance xl:text-4xl">
            Operación sincronizada en salón, cocina y caja en tiempo real.
          </h2>
          <p className="text-sm leading-relaxed text-slate-300">
            Cada ingreso valida roles y permisos por restaurante mediante sesiones seguras y
            sincronización en vivo.
          </p>

          <dl className="grid grid-cols-3 gap-4 border-t border-white/10 pt-5 text-xs">
            <div>
              <dt className="text-slate-400">Carta &amp; QR</dt>
              <dd className="mt-1 font-mono font-bold text-white">Tiempo real</dd>
            </div>
            <div>
              <dt className="text-slate-400">Comandas</dt>
              <dd className="mt-1 font-mono font-bold text-white">Cocina + Tickets</dd>
            </div>
            <div>
              <dt className="text-slate-400">Facturación</dt>
              <dd className="mt-1 font-mono font-bold text-white">AFIP / ARCA</dd>
            </div>
          </dl>
        </div>

        <p className="relative z-10 text-xs text-slate-400">
          SIBERICA · Ecosistema operativo para restaurantes argentinos
        </p>
      </aside>

      {/* RIGHT AUTH SURFACE */}
      <main className="flex min-h-screen flex-col justify-between p-4 sm:p-8 lg:col-span-7">
        <div className="mx-auto flex w-full max-w-md items-center justify-between">
          <a
            href="/"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg px-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-white hover:text-[#061B36]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <SibericaLogo variant="light" size="sm" className="lg:hidden" />
            <span className="hidden lg:inline">Portal SIBERICA</span>
          </a>
          <PWAInstallButton compact />
        </div>

        <div className="mx-auto my-6 w-full max-w-md rounded-2xl border border-[#DCE5F0] bg-white p-6 sm:p-8">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-700">
            {mode === 'login' ? (
              <KeyRound className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            <span>{mode === 'login' ? 'Acceso Operativo' : 'Recuperar Contraseña'}</span>
          </div>

          <h1 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-[#061B36] sm:text-3xl">
            {mode === 'login' ? title : 'Restablecer Contraseña'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {mode === 'login'
              ? subtitle
              : 'Solicitá un código temporal a tu correo o ingresá el código de 15 minutos emitido por el administrador de tu restaurante.'}
          </p>

          {mode === 'login' && savedAccounts.length > 0 && (
            <div className="mt-5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-3.5">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <BookmarkCheck className="h-3.5 w-3.5 text-blue-700" />
                  Correos recordados
                </span>
                <span className="font-mono tabular-nums">{savedAccounts.length}</span>
              </div>
              <div className="mt-2.5 space-y-2">
                {savedAccounts.map((acc) => {
                  const isSelected = email.trim().toLowerCase() === acc.email;
                  return (
                    <div
                      key={acc.email}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                        isSelected
                          ? 'border-blue-700/50 bg-sky-50/70'
                          : 'border-[#DCE5F0] bg-white hover:border-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSelectSavedAccount(acc)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#061B36] text-white">
                          <UserCheck className="h-3.5 w-3.5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-bold text-[#061B36]">
                            {acc.email}
                          </span>
                          <span className="block truncate text-[11px] text-slate-500">
                            {acc.contextLabel} · Clic para usar este correo
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleForgetAccount(acc.email)}
                        title="Quitar correo recordado"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {mode === 'login' && errorMessage && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {errorMessage}
            </div>
          )}

          {resetSuccess && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>{resetSuccess}</span>
            </div>
          )}

          {mode === 'reset' && resetError && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {resetError}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
              <label className="block text-xs font-semibold text-slate-700">
                Correo electrónico
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    name="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@turestaurante.com"
                    className="w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] py-2.5 pl-10 pr-3.5 text-sm text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </div>
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Contraseña
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={passwordInputRef}
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tu contraseña"
                    className="w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] py-2.5 pl-10 pr-10 text-sm text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                    className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-medium text-slate-700 select-none hover:bg-slate-100/70">
                <input
                  type="checkbox"
                  checked={rememberAccount}
                  onChange={(e) => setRememberAccount(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                <span className="flex-1">
                  Recordar mi correo en este dispositivo
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#061B36] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                <span>{submitting ? 'Ingresando...' : 'Ingresar'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setResetError(null);
                    setResetSuccess(null);
                    setMode('reset');
                  }}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                >
                  ¿Olvidaste tu contraseña? Recuperala por correo o con código
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleResetSubmit(e)} className="mt-5 space-y-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Correo electrónico
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="mozo@turestaurante.com"
                    className="mt-1.5 w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  disabled={sendingResetCode || submitting}
                  onClick={() => void handleRequestResetCode()}
                  className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 transition-colors hover:bg-blue-100 disabled:opacity-50"
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>{sendingResetCode ? 'Enviando código...' : 'Enviar código a mi correo'}</span>
                </button>
              </div>

              <label className="block text-xs font-semibold text-slate-700">
                Código de recuperación (15 min)
                <input
                  type="text"
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                  placeholder="Ej: A7K9P2"
                  className="mt-1.5 w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-sm font-bold uppercase tracking-widest text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Nueva contraseña (mínimo 6 caracteres)
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Confirmar nueva contraseña
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#061B36] transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setResetError(null);
                    setMode('login');
                  }}
                  className="min-h-[44px] flex-1 rounded-xl border border-[#DCE5F0] bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  Volver
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] flex-1 rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
                >
                  {submitting ? 'Guardando...' : 'Cambiar Contraseña'}
                </button>
              </div>
            </form>
          )}

          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-950">¿Querés probar el sistema ahora?</p>
                <p className="text-[11px] text-emerald-800">
                  Entrá al local de demostración precargado en 1 clic, sin registro.
                </p>
              </div>
              <button
                type="button"
                disabled={demoLoading || submitting}
                onClick={() => void handleEnterLiveDemo()}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {demoLoading ? 'Entrando...' : 'Probar Demo en Vivo'}
              </button>
            </div>
            {demoError && (
              <p className="mt-2 text-[11px] font-semibold text-red-700">{demoError}</p>
            )}
          </div>

          <div className="mt-5 border-t border-[#DCE5F0] pt-4 text-xs leading-relaxed text-slate-500">
            ¿Todavía no registraste tu restaurante? Creá tu cuenta en{' '}
            <a href="/saas" className="font-semibold text-blue-700 hover:underline">
              Planes &amp; Registro (/saas)
            </a>{' '}
            o desde{' '}
            <a href="/owner" className="font-semibold text-[#061B36] hover:underline">
              Owner SaaS
            </a>
            .
          </div>
        </div>

        <p className="text-center text-xs text-slate-400">
          SIBERICA · Acceso privado y seguro por restaurante
        </p>
      </main>
    </div>
  );
}
