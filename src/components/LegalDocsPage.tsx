import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { SibericaLogo } from './SibericaLogo.tsx';

interface LegalDocsPageProps {
  initialDoc: 'privacy' | 'terms';
  onBack?: () => void;
}

export function LegalDocsPage({ initialDoc, onBack }: LegalDocsPageProps) {
  const [activeDoc, setActiveDoc] = useState<'privacy' | 'terms'>(initialDoc);

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex flex-col">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#061B36]/95 text-white backdrop-blur-md">
        <div className="mx-auto flex max-w-[1040px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <a href="/" className="whitespace-nowrap shrink-0">
            <SibericaLogo variant="dark" size="sm" />
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveDoc('privacy');
                window.history.replaceState({}, '', '/privacidad');
              }}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors ${
                activeDoc === 'privacy'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Privacidad (Ley 25.326 / GDPR)
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveDoc('terms');
                window.history.replaceState({}, '', '/terminos');
              }}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors ${
                activeDoc === 'terms'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Términos y Condiciones
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1040px] flex-1 px-4 py-8 sm:px-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-4 text-xs font-bold text-[#061B36] hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver
            </button>
          ) : (
            <a
              href="/"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-4 text-xs font-bold text-[#061B36] hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver al Portal
            </a>
          )}
          <span className="text-xs font-semibold text-slate-500">Última actualización: Diciembre 2026</span>
        </div>

        <article className="rounded-2xl border border-[#DCE5F0] bg-white p-6 sm:p-8 shadow-xs space-y-6 text-sm leading-relaxed text-slate-700">
          {activeDoc === 'privacy' ? (
            <>
              <header className="border-b border-[#DCE5F0] pb-4">
                <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                  Protección de Datos Personales
                </p>
                <h1 className="mt-1 font-display text-2xl font-extrabold text-[#061B36]">
                  Política de Privacidad — SIBERICA
                </h1>
                <p className="mt-2 text-xs text-slate-600">
                  Conforme a la Ley N.º 25.326 de Protección de Datos Personales (República Argentina)
                  y principios equivalentes del Reglamento General de Protección de Datos (GDPR).
                </p>
              </header>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-[#061B36]">
                  1. Roles: Responsable vs. Encargado del Tratamiento
                </h2>
                <p>
                  Respecto de los administradores y personal de cada local gastronómico, SIBERICA actúa
                  como <strong>Responsable del Tratamiento</strong> de las credenciales de acceso y
                  datos de suscripción. Respecto de los comensales, reservas y pedidos de delivery de
                  cada restaurante, el establecimiento gastronómico es el{' '}
                  <strong>Responsable del Tratamiento</strong> y SIBERICA actúa exclusivamente como{' '}
                  <strong>Encargado del Tratamiento</strong>, manteniendo aislamiento lógico estricto
                  por local (Row-Level Security).
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-[#061B36]">
                  2. Datos tratados y finalidad
                </h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>Personal del local:</strong> correo electrónico, rol operativo, hashes
                    irreversibles de contraseña/PIN, auditoría antifraude y movimientos de caja.
                  </li>
                  <li>
                    <strong>Comensales y clientes:</strong> nombre, teléfono/WhatsApp para avisos de
                    reserva/pedido y dirección de entrega únicamente en delivery.
                  </li>
                  <li>
                    <strong>Pagos y facturación ARCA/AFIP:</strong> CUIT/DNI del receptor fiscal cuando
                    se emiten comprobantes oficiales. SIBERICA no almacena números completos ni códigos
                    de seguridad de tarjetas; los pagos digitales se procesan directamente en Mercado Pago.
                  </li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-[#061B36]">
                  3. Retención, cifrado y subencargados
                </h2>
                <p>
                  Las credenciales fiscales (.crt/.key de ARCA/AFIP) y tokens de pago se almacenan
                  cifrados con <strong>AES-256-GCM</strong>. Los registros técnicos de auditoría y
                  errores se depuran según la política de retención configurada (90 días por defecto),
                  mientras que los comprobantes comerciales se conservan por los plazos tributarios
                  vigentes. Cuando el local utiliza IA en modo Nube interviene Google Gemini API; en
                  Modo IA Local todo el procesamiento permanece en la red privada del establecimiento.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-[#061B36]">
                  4. Derechos ARCO y Autoridad de Control (AAIP)
                </h2>
                <p>
                  El titular puede ejercer gratuitamente los derechos de{' '}
                  <strong>Acceso, Rectificación, Actualización y Supresión (ARCO)</strong> conforme a
                  los artículos 14 a 16 de la Ley 25.326 y Arts. 15–22 del GDPR. Los comensales deben
                  dirigir su pedido al restaurante donde consumieron; los titulares de cuentas SaaS
                  pueden gestionarlo desde el panel de administración o vía soporte.
                </p>
                <p className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 text-xs text-slate-600">
                  La Agencia de Acceso a la Información Pública (AAIP), órgano de control de la Ley
                  25.326 en la República Argentina, tiene la atribución de atender denuncias y reclamos
                  por incumplimientos sobre protección de datos personales.
                </p>
              </section>
            </>
          ) : (
            <>
              <header className="border-b border-[#DCE5F0] pb-4">
                <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                  Condiciones Comerciales y Operativas
                </p>
                <h1 className="mt-1 font-display text-2xl font-extrabold text-[#061B36]">
                  Términos y Condiciones de Uso — SIBERICA
                </h1>
              </header>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-[#061B36]">1. Alcance del servicio SaaS</h2>
                <p>
                  SIBERICA provee herramientas de carta digital QR, gestión de salón, monitor de cocina,
                  caja, reservas, tienda online y facturación electrónica según las capacidades del plan
                  contratado por cada establecimiento.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-[#061B36]">
                  2. Cuentas, contraseñas y uso permitido
                </h2>
                <p>
                  Cada restaurante es responsable de custodiar las credenciales de su personal y
                  revocar accesos ante bajas laborales. Queda prohibido intentar acceder a datos de otros
                  locales, automatizar ataques o alterar el funcionamiento de la plataforma.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-[#061B36]">
                  3. Responsabilidad fiscal ante ARCA/AFIP
                </h2>
                <p>
                  La emisión de Facturas A, B, C y Notas de Crédito oficiales requiere obligatoriamente
                  que el establecimiento cargue su certificado digital (.crt) y clave privada (.key)
                  emitidos por ARCA/AFIP. La exactitud impositiva de CUIT, alícuotas, punto de venta y
                  declaraciones es responsabilidad exclusiva del contribuyente emisor.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-[#061B36]">
                  4. Propiedad intelectual y jurisdicción
                </h2>
                <p>
                  Cada establecimiento conserva la propiedad de su carta, precios, recetas y registros
                  comerciales. El software, marca y arquitectura pertenecen a SIBERICA. Para cualquier
                  controversia rigen las leyes de la República Argentina.
                </p>
              </section>
            </>
          )}
        </article>
      </main>
    </div>
  );
}
