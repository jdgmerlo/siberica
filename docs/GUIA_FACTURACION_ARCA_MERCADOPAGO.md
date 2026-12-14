# Guía Técnica, Legal, de Seguridad y Operación: Facturación (ARCA / ex-AFIP), Mercado Pago y Hardware en SIBERICA

> **Propósito de este documento**: Auditar con transparencia el estado real de los módulos de **Facturación Electrónica (ARCA)**, **Cobros (Mercado Pago / Caja)** y **Periféricos (Impresoras Térmicas y Posnet externo)** en SIBERICA, explicar **dónde se persisten los datos** en PostgreSQL y brindar el **manual operativo paso a paso** para configurar y usar el sistema en un restaurante.

---

## 1. Diagnóstico Legal, Técnico y de Seguridad

### 1.1 ARCA (ex-AFIP): ¿Qué es real y qué tiene limitaciones antes de Producción?

SIBERICA cuenta con una integración **SOAP real** contra los servicios web oficiales de ARCA en `server/afip.ts`:
- **WSAA** (`wsaahomo.afip.gov.ar` y `wsaa.afip.gov.ar`): firma criptográfica CMS/PKCS#7 con `openssl` usando el certificado X.509 (`.crt`) y clave privada (`.key`) del contribuyente, con caché de `Token` + `Sign` en PostgreSQL (`fiscal_configs`).
- **WSFEv1** (`wswhomo.afip.gov.ar` y `servicios1.afip.gov.ar`):
  - `FEDummy` para diagnóstico de servidores ARCA.
  - `FECompUltimoAutorizado` para obtener el último comprobante autorizado por punto de venta y tipo.
  - `FECAESolicitar` para obtención de **CAE oficial** en Factura A (`CbteTipo 1`), Nota de Crédito A (`3`), Factura B (`6`), Nota de Crédito B (`8`), Factura C (`11`) y Nota de Crédito C (`13`), incluyendo alícuotas de IVA (`3` = 0%, `4` = 10.5%, `5` = 21%, `6` = 27%), tipo de documento (`80` CUIT / `96` DNI / `99` Consumidor Final) y `CondicionIVAReceptorId` (RG 5616).
- **Código QR Fiscal (RG 4892)**: la vista de ticket térmico en `src/components/AdminCashBillingTab.tsx` genera la URL oficial `https://www.afip.gob.ar/fe/qr/?p=...` codificada en Base64.

#### ✅ Validación estricta vigente y alcance técnico de ARCA

1. **Cero CAE Simulado (bloqueo estricto si faltan parámetros/certificados)** (`src/db/repositories/cashAndBilling.ts`):
   - Para emitir **`Factura A/B/C`** o **`Nota de Crédito A/B/C`** bajo modo Electrónico ARCA WSFE, el restaurante **debe** tener configurados: CUIT válido (11 dígitos), certificado digital X.509 (`.crt`) y clave privada RSA (`.key`). Si falta cualquiera de esos parámetros, el backend y la UI **bloquean la emisión fiscal** y muestran un aviso claro indicando qué parámetro falta configurar (nunca se genera CAE falso o simulado).
   - Si el local todavía no tiene certificados de ARCA, puede operar legalmente con **`Ticket X (Interno No Fiscal)`** cambiando el modo de emisión o seleccionando `Ticket X`.
2. **Solo 2 modos de emisión soportados (`electronic_wsfe` | `internal`)**:
   - No existen controladores fiscales físicos (Epson/Hasar) ni opción heredada de controlador fiscal; la impresión térmica de tickets y comprobantes con QR fiscal RG 4892 se realiza sobre impresoras ESC/POS 58/80mm o navegador.
3. **Notas de Crédito en ARCA con `<ar:CbtesAsoc>`**:
   - `createCreditNoteForInvoice` solicita el CAE de Nota de Crédito (`3`, `8` o `13`) enviando el nodo XML `<ar:CbtesAsoc>` referenciando tipo, punto de venta y número oficial de la factura original anulada.
4. **Cifrado de clave privada y ticket WSAA en PostgreSQL**:
   - La clave privada `.key`, los tokens WSAA y credenciales de Mercado Pago se cifran en reposo con AES-256-GCM (`server/cryptoSecrets.ts`).
5. **Alícuota de IVA única por restaurante y `Concepto=1` fijo**:
   - Se utiliza una única alícuota por defecto del local (`defaultVatRate`, ej. 21%) y `Concepto=1` (Productos) para el total de la factura, sin discriminación multi-alícuota por ítem (ej. 21% y 10.5% mezclados en un mismo ticket).

---

### 1.2 Mercado Pago: ¿Qué es real y qué es simulado?

1. **Checkout QR en Mesa (`/qr` -> `createQrPaymentIntent`)**:
   - **Real**: Cuando el restaurante carga su `Access Token` (`APP_USR-...`), SIBERICA crea una preferencia real en `POST https://api.mercadopago.com/checkout/preferences` con `external_reference: "restia:<tenantId>:<intentId>"`, clave de idempotencia (`X-Idempotency-Key` + índice único en PostgreSQL) y `notification_url` apuntando a `/api/webhooks/mercadopago/<tenantId>`.
   - **Simulado**: Si no hay `Access Token`, crea un intento `mercadopago_simulated` (`SIM-PREF-...`) mostrando alias/link estático y requiere confirmación manual del mozo/admin desde `/waiter` o `/admin`.
2. **Tienda Online Delivery / Retiro (`/pedir/:slug`)**:
   - **Sin pasarela Checkout Pro automática**: Si el cliente selecciona Mercado Pago en `/pedir/:slug`, el pedido queda registrado con esa preferencia de pago para coordinar cobro manual (link/alias) al entregar o por WhatsApp. No genera link de Checkout Pro automático.
3. **Suscripciones B2B del SaaS (`/saas` y `/admin`)**:
   - **Real**: Usa `POST https://api.mercadopago.com/preapproval` cuando el Owner configura `SAAS_MP_ACCESS_TOKEN` / `saasMpAccessToken` y recibe notificaciones en `/api/webhooks/saas/mercadopago`.

#### ⚠️ Aclaración operativa importante: Cobro QR vs Factura ARCA
Cuando un comensal paga su mesa vía Mercado Pago QR y llega el webhook aprobado:
- SIBERICA marca los pedidos de la mesa como `paymentStatus = 'paid'` y registra el ingreso en `cash_movements` (`category: 'venta_qr'`) si hay caja abierta.
- **No emite automáticamente una Factura A/B/C en ARCA**. Si el cliente solicita factura fiscal luego de haber pagado por QR, el cajero debe emitirla como **venta directa de mostrador** (sin vincular el pedido ya pagado), teniendo presente que eso generará un nuevo movimiento de caja si se vuelve a imputar el medio de pago.

---

### 1.3 Seguridad de Datos y Webhooks

- **Aislamiento y exposición al navegador**: Ni los certificados `.crt` / clave privada `.key` de ARCA ni los `Access Token` o `Webhook Secret` de Mercado Pago se envían jamás al frontend (`serializeSafeFiscalConfig` y `serializeSafeTenant` solo exponen flags booleanos `hasAfipCertificate`, `hasMercadoPagoApiToken`, etc.).
- **Credenciales en base de datos**: `afipPrivateKeyPem`, `afipWsaaToken`, `afipWsaaSign`, `mercadoPagoAccessToken`, `mercadoPagoWebhookSecret` y `saasMpAccessToken` se guardan actualmente en columnas de texto en PostgreSQL sin cifrado por envolvente a nivel aplicación. **Recomendación obligatoria en producción**: habilitar SSL/TLS en la conexión a PostgreSQL, cifrado de disco/volumen en el servidor y backups cifrados con acceso restringido.
- **Hardening aplicado en Webhooks de Mercado Pago (durante esta auditoría)**:
  - Se corrigió una vulnerabilidad en `processMercadoPagoWebhook` y `processSaasMpWebhook` (`src/db/repository.ts`) que permitía saltear la validación contra la API de Mercado Pago si un atacante enviaba `external_reference` y `status: "approved"` directamente en el body JSON, o omitía `x-signature`/`data.id`.
  - Ahora: (a) se rechaza todo webhook si el restaurante/SaaS no tiene credenciales configuradas; (b) si hay `Webhook Secret`, la firma HMAC-SHA256 (`x-signature`) y `data.id` son estrictamente obligatorios; y (c) si hay `Access Token`, **siempre** se consulta la API oficial de Mercado Pago (`/v1/payments/:id` o `/preapproval/:id`) ignorando cualquier `status` o `external_reference` falsificado en el body.

---

## 2. ¿Dónde se guarda todo lo facturado si hoy instalás SIBERICA en un restaurante?

**El 100% de la información fiscal, financiera y de auditoría se almacena en la base de datos PostgreSQL del servidor** (esquema en `src/db/schema.ts`). No depende de memoria volátil ni del navegador (`localStorage`).

| Tabla PostgreSQL | Qué guarda exactamente |
|---|---|
| **`fiscal_configs`** | Razón social, CUIT, condición IVA, punto de venta (`0001`), modo de emisión, IIBB, alícuota IVA por defecto, entorno (`homologacion` / `produccion`), certificado `.crt`, clave `.key` y ticket WSAA en caché. |
| **`invoices`** | Cada comprobante emitido (`Factura A`, `B`, `C`, `Ticket X`, `Nota de Crédito A/B/C`), número correlativo (`0001-00000012`), datos del receptor, neto gravado, IVA, descuento, propina, total en centavos, detalle de pagos mixtos (`payments_json`), `cae`, `cae_due_date`, estado (`issued` / `voided_by_credit_note`) y referencia a caja/pedido. |
| **`cash_registers`** | Apertura y cierre de cada turno por sucursal (`opening_cash_cents`, `expected_cash_cents`, `declared_cash_cents`, `difference_cents`, arqueo por denominación de billetes en `closing_breakdown_json`). |
| **`cash_movements`** | Libro diario de caja: ventas facturadas, cobros QR por webhook (`venta_qr`), ingresos/egresos manuales (proveedores, retiros), reversas por Notas de Crédito y propinas. |
| **`fiscal_closures`** | Historial inmutable de **Reportes X** y **Cierres Z** (`z_number`, rango de comprobantes desde/hasta, totales por medio de pago, neto e IVA del período). |
| **`qr_payment_intents`** | Cada intención de cobro QR en mesa (entera, dividida en partes iguales o por ítems), propina, preferencia de Mercado Pago y `external_payment_id` conciliado. |
| **`audit_logs`** | Trazabilidad inmutable de quién y cuándo actualizó config fiscal, abrió/cerró caja, emitió factura o nota de crédito, o acreditó un webhook (`INVOICE_ISSUED`, `CREDIT_NOTE_ISSUED`, `FISCAL_CLOSURE_Z`, `QR_PAYMENT_APPROVED`). |

### Exportación para el Contador
Desde **Admin -> Caja y Facturación -> Comprobantes & Cierre Z**, el restaurante puede descargar en cualquier momento:
- **Libro IVA Ventas (CSV)**
- **Movimientos de Caja (CSV)**
- **Paquete Contable ZIP** (`/api/admin/cash/export-zip`), que empaqueta en un `.zip`: `libro_iva_ventas.csv`, `movimientos_caja.csv`, `cierres_xz.csv`, `facturas_detalle.json` y `resumen_contable.txt`.

---

## 3. Manual Paso a Paso: Cómo Configurar y Usar ARCA (ex-AFIP)

### Paso 1: Generar Clave Privada y Solicitud de Certificado (CSR)
En una computadora con OpenSSL instalado, ejecutá:

```bash
# 1. Generar clave privada RSA de 2048 bits (guardar este archivo .key con máxima seguridad)
openssl genrsa -out restia_privada.key 2048

# 2. Generar CSR (reemplazá Razón Social, CUIT sin guiones y alias)
openssl req -new -key restia_privada.key -subj "/C=AR/O=TU_RAZON_SOCIAL/CN=SIBERICA/serialNumber=CUIT 30712345679" -out pedido.csr
```

### Paso 2: Obtener el Certificado (`.crt`) y Habilitar el Web Service en ARCA

#### Para Pruebas (Entorno Homologación / WSASS)
1. Ingresá a ARCA con Clave Fiscal y habilitá el servicio **WSASS - Autogestión Certificados Homologación**.
2. Subí el archivo `pedido.csr` y descargá el certificado `.crt`.
3. En WSASS creá la autorización del servicio **`wsfe`** (Facturación Electrónica) para el alias de tu certificado.

#### Para Facturación Real (Entorno Producción)
1. Ingresá a ARCA con Clave Fiscal -> **Administración de Certificados Digitales**.
2. Creá un alias (ej. `restia-prod`), subí `pedido.csr` y descargá el `.crt` definitivo.
3. Ingresá a **Administrador de Relaciones de Clave Fiscal** -> **Nueva Relación**:
   - Servicio: **ARCA -> WebServices -> Facturación Electrónica (`wsfe`)**.
   - Representante: seleccioná el **Computador Fiscal / Alias** creado en el punto 2.
4. Ingresá a **Administración de Puntos de Venta y Domicilios** en ARCA y creá un Punto de Venta nuevo de tipo **RECE - Factura Electrónica Web Services** (por ejemplo `0002`, distinto al que uses en Facturador Web o controlador físico).

### Paso 3: Cargar todo en SIBERICA
1. Ingresá al panel del restaurante (`/admin`) -> pestaña **Caja y Facturación** -> sub-pestaña **Configuración Fiscal (AFIP/ARCA)**.
2. Completá Razón Social, CUIT, Condición frente al IVA, Punto de Venta (`0002`), Modo **Factura Electrónica WebService (ARCA WSFE)**, IIBB, Inicio de Actividades y Alícuota IVA por defecto.
3. En **Conexión Real ARCA / AFIP (WSAA + WSFEv1)**:
   - Elegí **Homologación / Pruebas** (primero) o **Producción (CAE Fiscal Real)**.
   - Subí o pegá el `.crt` (Certificado X.509) y la `.key` (Clave Privada RSA).
4. Hacé clic en **Guardar Configuración Fiscal en PostgreSQL**.
5. Hacé clic en **Probar Conexión ARCA**: debe devolver `WSFE Dummy: OK`, `WSAA: Autenticado` y el último número autorizado para ese punto de venta.

### Paso 4: Operación Diaria de Facturación y Caja
1. **Abrir Turno de Caja**: en *Turno, Movimientos & Arqueo*, elegí sucursal, nombre del turno (ej. Mediodía/Noche), fondo inicial de cambio y abrí la caja (o activá *Modo Expreso* en Config. Fiscal si facturás sin arqueo de caja).
2. **Cobrar y Facturar (POS)**:
   - Seleccioná una mesa pendiente a la izquierda (podés cobrar la **cuenta completa**, dividir en **partes iguales** o elegir **por ítems consumidos**) o cargá una venta de **Mostrador**.
   - Elegí tipo de comprobante (`Factura B`, `Factura A` con CUIT obligatorio, `Factura C` si sos Monotributista, o `Ticket X` interno).
   - Seleccioná 1 medio de pago o **Pago Mixto** (ej. parte Efectivo, parte Mercado Pago, parte Tarjeta/Posnet con n° de lote/cupón).
   - Confirmá **Emitir y Cobrar**: SIBERICA obtiene el CAE en ARCA (o emite Ticket X), descuenta/marca pagos y abre la vista previa lista para imprimir en térmica o navegador.
3. **Anular un Comprobante (Nota de Crédito)**: en *Comprobantes & Cierre Z*, tocá el ícono de anulación sobre la factura para emitir la Nota de Crédito correspondiente y revertir el movimiento contable de caja sin borrar el historial fiscal.
4. **Cierre de Turno y Cierre Z**:
   - Generá **Reporte X** (parcial de turno sin cerrar) o **Cierre Z** (cierre fiscal del período).
   - Cerrá la caja cargando el conteo de billetes por denominación (opcional **Cierre Ciego**, que oculta el teórico al cajero hasta cerrar para evitar manipulaciones).

---

## 4. Manual Paso a Paso: Cómo Configurar y Usar Mercado Pago

### 4.1 Mercado Pago para Cobros del Restaurante (Mesas QR y Caja)
1. Ingresá en `/admin` -> **Medios de Pago** (`AdminPaymentSettingsTab.tsx`).
2. **Configuración Básica (Cobro asistido / Alias)**:
   - Activá **Habilitar cobros con Mercado Pago**.
   - Cargá tu Alias/CVU o Link de Pago fijo para mostrarle al cliente.
3. **Configuración Profesional Automática (Checkout QR + Webhook)**:
   - Entrá a [Mercado Pago Developers](https://www.mercadopago.com.ar/developers/panel/app) -> Tu aplicación -> **Credenciales de producción**.
   - Copiá el **Access Token** (`APP_USR-...`) y pegalo en SIBERICA en *Access Token Privado (Checkout Pro API)*.
   - Copiá la **URL de Webhook** que muestra SIBERICA (`https://TU-DOMINIO/api/webhooks/mercadopago/<ID_RESTAURANTE>`) y pegala en Mercado Pago Developers -> **Webhooks** seleccionando el evento **`Pagos (payment)`**.
   - Copiá la **Clave Secreta (Webhook Secret)** que te da Mercado Pago al guardar el webhook y pegala en SIBERICA en *Webhook Secret (Firma HMAC-SHA256)*. Guardá los cambios.
4. **Cómo funciona en la mesa**:
   - El comensal escanea el QR de la mesa, toca **Pagar cuenta** (toda la mesa, dividido en partes iguales o seleccionando sus platos, con propina opcional) y toca **Pagar con Mercado Pago**.
   - Paga en Checkout Pro (dinero en cuenta, débito o crédito); al aprobarse, Mercado Pago dispara el webhook HMAC a SIBERICA, que consulta `/v1/payments/:id`, marca los pedidos como pagados, avisa en tiempo real por WebSocket a `/waiter` y `/admin` y registra el ingreso en la caja abierta.
   - Si el cliente pagó por fuera (transferencia o alias manual), el mozo/admin puede confirmarlo desde el botón de conciliación manual de la intención de pago.

### 4.2 Mercado Pago para Suscripciones B2B del SaaS (Consola Owner)
- En `/owner` -> Configuración SaaS (o variables de entorno `.env` `SAAS_MP_ACCESS_TOKEN` y `SAAS_MP_WEBHOOK_SECRET`), el Owner configura el token de la plataforma y apunta el webhook de suscripciones (`/preapproval`) a:
  `https://TU-DOMINIO/api/webhooks/saas/mercadopago`.

---

## 5. Compatibilidad de Hardware: Impresoras Térmicas y Posnet Externo

| Dispositivo | ¿Soportado / Detectado? | Cómo funciona hoy en SIBERICA |
|---|---|---|
| **Impresoras Térmicas ESC/POS (58mm / 80mm)** | **SÍ (Soportado)** | Desde `/admin` (Config. de Impresoras) soporta dos modos reales definidos en `src/utils/escpos.ts` y `server.ts`:<br>1. **USB / Serial (Web Serial API)** en Chrome/Edge de escritorio (9600 baudios) directamente desde el navegador.<br>2. **Red LAN TCP (Puerto 9100)** enviando bytes ESC/POS raw desde el servidor backend (`POST /api/staff/print-escpos`). |
| **Posnet / Lapos / Clover / Mercado Pago Point** | **Registro contable manual** | El sistema no se acopla por cable/Bluetooth a terminales Posnet/Point.<br>Cuando elegís **`Tarjeta / Posnet`** en la Caja POS, el cajero cobra en la terminal física externa y puede anotar el número de lote/cupón en el campo de referencia para que quede asentado en el arqueo y cierre Z. |
