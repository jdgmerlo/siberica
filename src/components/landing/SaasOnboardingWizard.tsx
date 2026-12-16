import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  MailCheck,
  ShieldCheck,
  Store,
  Upload,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { apiRequest } from '../../services/apiClient.ts';
import {
  formatARS,
  type AuthUserSummary,
  type BillingCycle,
  type MembershipSummary,
  type SaasPlanRecord,
  type Tenant,
} from '../../types.ts';
import { validateOnboardingPhone } from '../../utils/argentinaValidation.ts';
import { InlineErrorAlert } from '../ErrorReporterProvider.tsx';

export interface OnboardingAuthSuccessPayload {
  token: string;
  user: AuthUserSummary;
  memberships: MembershipSummary[];
  tenant: Tenant;
}

interface SaasOnboardingWizardProps {
  plans: SaasPlanRecord[];
  billingCycle: BillingCycle;
  onChangeBillingCycle: (cycle: BillingCycle) => void;
  selectedPlanCode: string;
  onChangeSelectedPlanCode: (code: string) => void;
  step: 1 | 2 | 3;
  onChangeStep: (step: 1 | 2 | 3) => void;
  onAuthComplete: (
    payload: OnboardingAuthSuccessPayload,
    options?: { openImport?: boolean },
  ) => void;
}

export function SaasOnboardingWizard({
  plans,
  billingCycle,
  onChangeBillingCycle,
  selectedPlanCode,
  onChangeSelectedPlanCode,
  step,
  onChangeStep,
  onAuthComplete,
}: SaasOnboardingWizardProps) {
  const [restaurantName, setRestaurantName] = useState('');
  const [city, setCity] = useState('Buenos Aires');
  const [branchName, setBranchName] = useState('Casa Central');
  const [branchAddress, setBranchAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [startTrial, setStartTrial] = useState(true);
  const [paymentGateway, setPaymentGateway] = useState<'mercadopago' | 'stripe' | 'transfer'>(
    'mercadopago',
  );
  const [cardLast4, setCardLast4] = useState('4242');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  const [verificationId, setVerificationId] = useState<number | null>(null);
  const [verificationPreviewCode, setVerificationPreviewCode] = useState<string | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [onboardingSubmitting, setOnboardingSubmitting] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);

  const [provisionedPayload, setProvisionedPayload] = useState<OnboardingAuthSuccessPayload | null>(
    null,
  );
  const [provisionedQrToken, setProvisionedQrToken] = useState<string>('');

  const selectedPlanObj = plans.find((p) => p.code === selectedPlanCode) || plans[0] || null;
  const isFreeSelectedPlan = selectedPlanObj ? selectedPlanObj.monthlyPriceCents === 0 : false;
  const selectedPriceCents = selectedPlanObj
    ? billingCycle === 'annual'
      ? selectedPlanObj.annualPriceCents
      : selectedPlanObj.monthlyPriceCents
    : 0;

  const handleStartOnboarding = async (e: FormEvent) => {
    e.preventDefault();
    setOnboardingError(null);

    const phoneCheck = validateOnboardingPhone(phone);
    if (!phoneCheck.valid) {
      setOnboardingError(phoneCheck.error);
      return;
    }

    setOnboardingSubmitting(true);
    const chosenPlan = plans.find((p) => p.code === selectedPlanCode);
    const isFreeChosen = Boolean(chosenPlan && chosenPlan.monthlyPriceCents === 0);
    const effectiveMode = isFreeChosen ? 'pay_now' : startTrial ? 'trial' : 'pay_now';
    try {
      const data = await apiRequest<{
        verificationId: number;
        verificationCodePreview?: string | null;
      }>('/api/public/onboarding/start', {
        method: 'POST',
        body: {
          restaurantName: restaurantName.trim(),
          city: city.trim(),
          branchName: branchName.trim() || 'Casa Central',
          branchAddress: branchAddress.trim(),
          phone: phone.trim(),
          planCode: selectedPlanCode,
          billingCycle,
          startMode: effectiveMode,
          paymentGateway: effectiveMode === 'pay_now' && !isFreeChosen ? paymentGateway : undefined,
          cardLast4: effectiveMode === 'pay_now' && !isFreeChosen ? cardLast4.trim() : undefined,
          adminName: adminName.trim(),
          adminEmail: adminEmail.trim(),
          password: adminPassword,
        },
        fallbackError: 'No se pudo iniciar el registro.',
      });
      setVerificationId(Number(data.verificationId));
      setVerificationPreviewCode(data.verificationCodePreview || null);
      setVerificationCode(data.verificationCodePreview || '');
      onChangeStep(2);
    } catch (err) {
      setOnboardingError(err instanceof Error ? err.message : 'Error iniciando registro.');
    } finally {
      setOnboardingSubmitting(false);
    }
  };

  const handleVerifyOnboarding = async (e: FormEvent) => {
    e.preventDefault();
    if (!verificationId) return;
    setOnboardingError(null);
    setOnboardingSubmitting(true);
    const chosenPlan = plans.find((p) => p.code === selectedPlanCode);
    const isFreeChosen = Boolean(chosenPlan && chosenPlan.monthlyPriceCents === 0);
    try {
      const data = await apiRequest<{
        token: string;
        user: AuthUserSummary;
        memberships?: MembershipSummary[];
        tenant: Tenant;
        initialTable?: { qrToken?: string };
        table?: { qrToken?: string };
      }>('/api/public/onboarding/verify', {
        method: 'POST',
        body: {
          verificationId,
          email: adminEmail.trim(),
          code: verificationCode.trim(),
          paymentGateway: !isFreeChosen && !startTrial ? paymentGateway : undefined,
          cardLast4: !isFreeChosen && !startTrial ? cardLast4.trim() : undefined,
        },
        fallbackError: 'Código inválido o vencido.',
      });
      setProvisionedPayload({
        token: data.token,
        user: data.user,
        memberships: data.memberships || [],
        tenant: data.tenant,
      });
      setProvisionedQrToken(data.initialTable?.qrToken || data.table?.qrToken || '');
      onChangeStep(3);
    } catch (err) {
      setOnboardingError(err instanceof Error ? err.message : 'Error verificando cuenta.');
    } finally {
      setOnboardingSubmitting(false);
    }
  };

  return (
    <section id="registro" className="border-t border-[#DCE5F0] bg-white py-14">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
              Alta Online Autogestionada
            </p>
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#061B36] sm:text-3xl">
              Creá tu restaurante en 2 minutos
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Provisionamos al instante tu sucursal, salón principal, la primera mesa QR (M-01)
              y tu cuenta administrativa con verificación por código de seguridad.
            </p>

            <ol className="space-y-3 pt-2 text-xs">
              <li
                className={`flex items-start gap-3 rounded-xl border p-3.5 ${
                  step === 1
                    ? 'border-blue-700 bg-sky-50/70'
                    : 'border-[#DCE5F0] bg-[#F8FAFC]'
                }`}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#061B36] font-mono text-xs font-bold text-white">
                  1
                </span>
                <div>
                  <p className="font-bold text-[#061B36]">Datos del local, plan y acceso</p>
                  <p className="text-slate-600">
                    Elegís prueba gratuita de 14 días o activación paga inmediata.
                  </p>
                </div>
              </li>
              <li
                className={`flex items-start gap-3 rounded-xl border p-3.5 ${
                  step === 2
                    ? 'border-blue-700 bg-sky-50/70'
                    : 'border-[#DCE5F0] bg-[#F8FAFC]'
                }`}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#061B36] font-mono text-xs font-bold text-white">
                  2
                </span>
                <div>
                  <p className="font-bold text-[#061B36]">Verificación con código de 6 dígitos</p>
                  <p className="text-slate-600">
                    Validamos tu correo para habilitar tu restaurante de forma segura.
                  </p>
                </div>
              </li>
              <li
                className={`flex items-start gap-3 rounded-xl border p-3.5 ${
                  step === 3
                    ? 'border-emerald-700 bg-emerald-50/70'
                    : 'border-[#DCE5F0] bg-[#F8FAFC]'
                }`}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#061B36] font-mono text-xs font-bold text-white">
                  3
                </span>
                <div>
                  <p className="font-bold text-[#061B36]">Panel Admin listo + Mesa M-01 QR</p>
                  <p className="text-slate-600">
                    Entrás directo con guía paso a paso para cargar tu carta y probar tu QR.
                  </p>
                </div>
              </li>
            </ol>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-[#DCE5F0] bg-[#F8FAFC] p-6 sm:p-7 space-y-4">
              {onboardingError && (
                <InlineErrorAlert
                  message={onboardingError}
                  onClear={() => setOnboardingError(null)}
                />
              )}

              {step === 1 && (
                <form onSubmit={(e) => void handleStartOnboarding(e)} className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Nombre del restaurante
                      <input
                        type="text"
                        required
                        value={restaurantName}
                        onChange={(e) => setRestaurantName(e.target.value)}
                        placeholder="Ej: Bodegón El Sol"
                        className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2.5 text-sm focus:border-blue-700 focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Ciudad
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2.5 text-sm focus:border-blue-700 focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Sucursal principal
                      <input
                        type="text"
                        value={branchName}
                        onChange={(e) => setBranchName(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2.5 text-sm focus:border-blue-700 focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Dirección (opcional)
                      <input
                        type="text"
                        value={branchAddress}
                        onChange={(e) => setBranchAddress(e.target.value)}
                        placeholder="Av. Corrientes 1234"
                        className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2.5 text-sm focus:border-blue-700 focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="block text-xs font-semibold text-slate-700">
                    WhatsApp / Teléfono único del local
                    <input
                      type="tel"
                      required
                      maxLength={24}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+54 9 11 4567-8901"
                      className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2.5 text-sm focus:border-blue-700 focus:outline-none"
                    />
                    <span className="mt-1 block text-[11px] font-normal text-slate-500">
                      Validación anti-multicuentas: un número único habilita una sola prueba gratuita. No necesitás CUIT para empezar.
                    </span>
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Plan elegido
                      <select
                        value={selectedPlanCode}
                        onChange={(e) => onChangeSelectedPlanCode(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2.5 text-sm font-semibold focus:border-blue-700 focus:outline-none"
                      >
                        {plans.map((p) => (
                          <option key={p.id} value={p.code}>
                            {p.name} ({formatARS(billingCycle === 'annual' ? p.annualPriceCents : p.monthlyPriceCents)}/
                            {billingCycle === 'annual' ? 'año' : 'mes'})
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block text-xs font-semibold text-slate-700">
                      Ciclo de facturación
                      <select
                        value={billingCycle}
                        onChange={(e) => onChangeBillingCycle(e.target.value as BillingCycle)}
                        className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2.5 text-sm focus:border-blue-700 focus:outline-none"
                      >
                        <option value="monthly">Mensual</option>
                        <option value="annual">Anual (ahorrá 2 meses)</option>
                      </select>
                    </label>
                  </div>

                  {selectedPlanObj && !isFreeSelectedPlan && (
                    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-700">
                      <p className="font-bold text-[#061B36]">
                        {selectedPlanObj.name} ·{' '}
                        <span className="font-mono text-blue-800">
                          {selectedPlanObj.limitsJson.maxBranches}{' '}
                          {selectedPlanObj.limitsJson.maxBranches === 1 ? 'sucursal' : 'sucursales'} ·{' '}
                          {selectedPlanObj.limitsJson.maxTables} mesas ·{' '}
                          {selectedPlanObj.limitsJson.monthlyAiRequests} consultas IA/mes
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600">{selectedPlanObj.tagline}</p>
                    </div>
                  )}

                  {isFreeSelectedPlan ? (
                    <div className="rounded-xl border border-blue-200 bg-sky-50/70 p-3.5 text-xs text-blue-950 space-y-1">
                      <p className="font-bold">Plan Starter Free ($0/mes) — Sin tarjeta ni vencimiento</p>
                      <p className="text-blue-900/90">
                        Activás al instante tu Carta Digital QR (hasta 5 mesas y 15 platos) con presencia gratuita en SIBERICA Go. No se solicita tarjeta ni pago recurrente.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#DCE5F0] bg-white p-3.5 space-y-3">
                      <p className="text-xs font-bold text-[#061B36]">Modalidad de inicio</p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setStartTrial(true)}
                          className={`rounded-xl border px-3 py-2.5 text-left text-xs ${
                            startTrial
                              ? 'border-blue-700 bg-sky-50 text-blue-950 font-bold'
                              : 'border-[#DCE5F0] text-slate-700'
                          }`}
                        >
                          Prueba gratuita ({selectedPlanObj?.trialDays || 14} días)
                          <span className="mt-0.5 block font-normal text-[11px] text-slate-500">
                            Sin cargo hoy. Configurá y probá primero.
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setStartTrial(false)}
                          className={`rounded-xl border px-3 py-2.5 text-left text-xs ${
                            !startTrial
                              ? 'border-blue-700 bg-sky-50 text-blue-950 font-bold'
                              : 'border-[#DCE5F0] text-slate-700'
                          }`}
                        >
                          Suscripción paga inmediata ({formatARS(selectedPriceCents)})
                          <span className="mt-0.5 block font-normal text-[11px] text-slate-500">
                            Emite comprobante y activa renovación automática.
                          </span>
                        </button>
                      </div>

                      {!startTrial && (
                        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                          <label className="block text-xs font-semibold text-slate-700">
                            Pasarela de pago
                            <select
                              value={paymentGateway}
                              onChange={(e) =>
                                setPaymentGateway(
                                  e.target.value as 'mercadopago' | 'stripe' | 'transfer',
                                )
                              }
                              className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3 py-2 text-xs"
                            >
                              <option value="mercadopago">Mercado Pago Suscripciones</option>
                              <option value="stripe">Tarjeta Internacional / Visa-Master</option>
                              <option value="transfer">Débito / Transferencia Verificada</option>
                            </select>
                          </label>
                          <label className="block text-xs font-semibold text-slate-700">
                            Últimos 4 dígitos (referencia)
                            <input
                              type="text"
                              maxLength={4}
                              value={cardLast4}
                              onChange={(e) => setCardLast4(e.target.value)}
                              className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3 py-2 font-mono text-xs"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 border-t border-[#DCE5F0] pt-3">
                    <label className="block text-xs font-semibold text-slate-700">
                      Tu nombre
                      <input
                        type="text"
                        required
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        placeholder="Martín Pérez"
                        className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Correo de acceso (Admin)
                      <input
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="admin@turestaurante.com"
                        className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Contraseña (mín. 6)
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="••••••••"
                        className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                      />
                    </label>
                  </div>

                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Al continuar, aceptás los{' '}
                    <a
                      href="/terminos"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-blue-700 underline hover:text-blue-800"
                    >
                      Términos y Condiciones
                    </a>{' '}
                    y la{' '}
                    <a
                      href="/privacidad"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-blue-700 underline hover:text-blue-800"
                    >
                      Política de Privacidad
                    </a>{' '}
                    de SIBERICA (Ley 25.326 de Protección de Datos Personales).
                  </p>

                  <button
                    type="submit"
                    disabled={onboardingSubmitting}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#061B36] px-5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                  >
                    <MailCheck className="h-4 w-4" />
                    {onboardingSubmitting
                      ? 'Generando código de verificación...'
                      : 'Enviar código de verificación y continuar'}
                  </button>
                </form>
              )}

              {step === 2 && (
                <form onSubmit={(e) => void handleVerifyOnboarding(e)} className="space-y-4">
                  <div className="flex items-start gap-3 rounded-xl border border-[#DCE5F0] bg-white p-4">
                    <KeyRound className="mt-0.5 h-5 w-5 text-blue-700 shrink-0" />
                    <div className="text-xs text-slate-600 space-y-1">
                      <p className="font-bold text-[#061B36]">
                        Verificá tu correo: <span className="font-mono">{adminEmail}</span>
                      </p>
                      <p>
                        Ingresá el código de 6 dígitos para crear tu restaurante{' '}
                        <strong>{restaurantName}</strong> con el plan{' '}
                        <strong>{selectedPlanCode}</strong>.
                      </p>
                    </div>
                  </div>

                  {verificationPreviewCode && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                      <p className="font-bold">Código generado en entorno de evaluación:</p>
                      <p className="mt-1 font-mono text-lg font-extrabold tracking-widest">
                        {verificationPreviewCode}
                      </p>
                    </div>
                  )}

                  <label className="block text-xs font-semibold text-slate-700">
                    Código de verificación (6 dígitos)
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value)}
                      placeholder="000000"
                      className="mt-1 w-full rounded-xl border border-[#DCE5F0] bg-white px-4 py-3 font-mono text-xl font-extrabold tracking-[0.35em] text-center"
                    />
                  </label>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeStep(1)}
                      className="min-h-[44px] rounded-xl border border-[#DCE5F0] bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Volver atrás
                    </button>
                    <button
                      type="submit"
                      disabled={onboardingSubmitting || verificationCode.trim().length < 6}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      {onboardingSubmitting
                        ? 'Creando cuenta del restaurante...'
                        : isFreeSelectedPlan
                          ? 'Confirmar y Activar Plan Gratis ($0)'
                          : startTrial
                            ? 'Confirmar y Activar Prueba'
                            : 'Confirmar Pago y Activar'}
                    </button>
                  </div>
                </form>
              )}

              {step === 3 && provisionedPayload && (
                <div className="space-y-4">
                  <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                    <CheckCircle2 className="mt-0.5 h-6 w-6 text-emerald-700 shrink-0" />
                    <div className="text-xs text-emerald-950 space-y-1">
                      <p className="text-sm font-extrabold">
                        ¡{provisionedPayload.tenant.name} ya está operativo!
                      </p>
                      <p>
                        Plan activo: <strong className="font-mono">{provisionedPayload.tenant.plan}</strong> · Estado:{' '}
                        <strong>
                          {provisionedPayload.tenant.subscriptionStatus === 'trialing'
                            ? 'Prueba gratuita 14 días'
                            : isFreeSelectedPlan
                              ? 'Plan Starter Free activo ($0/mes)'
                              : 'Suscripción activa'}
                        </strong>
                      </p>
                    </div>
                  </div>

                  {provisionedQrToken && (
                    <div className="rounded-xl border border-[#DCE5F0] bg-white p-4 text-xs space-y-2">
                      <p className="font-bold text-[#061B36]">
                        Primera Mesa QR lista para probar (M-01)
                      </p>
                      <p className="font-mono text-slate-600 break-all">
                        /qr/{provisionedQrToken}
                      </p>
                      <a
                        href={`/qr/${encodeURIComponent(provisionedQrToken)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                      >
                        Probar Carta QR de Mesa M-01
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}

                  {(() => {
                    const provisionedPlanObj = plans.find(
                      (p) => p.code === provisionedPayload.tenant.plan,
                    );
                    const canUseAiImporter = provisionedPlanObj
                      ? Boolean(provisionedPlanObj.featuresJson.aiMenuImporter)
                      : provisionedPayload.tenant.plan !== 'Starter';
                    return (
                      <div
                        className={`grid grid-cols-1 gap-2.5 ${canUseAiImporter ? 'sm:grid-cols-2' : ''}`}
                      >
                        {canUseAiImporter && (
                          <button
                            type="button"
                            onClick={() => onAuthComplete(provisionedPayload, { openImport: true })}
                            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white hover:bg-blue-800"
                          >
                            <Upload className="h-4 w-4" />
                            Importar Carta con IA (30s)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onAuthComplete(provisionedPayload)}
                          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#061B36] px-4 text-sm font-bold text-white hover:bg-slate-800"
                        >
                          <Store className="h-4 w-4 text-sky-400" />
                          Ir al Panel Admin
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
