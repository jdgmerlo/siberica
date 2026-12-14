# Manual Completo para Clientes — SIBERICA SaaS Gastronómico

Bienvenido a **SIBERICA**, la plataforma integral multi-tenant diseñada específicamente para bares, cafés, bistrós, pizzerías, restaurantes y franquicias gastronómicas de Argentina.

Este manual explica **qué hace cada módulo y funcionalidad del sistema**, cómo se operan en el día a día y **en qué plan está disponible cada herramienta**.

---

## 1. Planes y Precios Competitivos (Argentina · ARS)

SIBERICA ofrece todo integrado por nivel, **sin cobrar extras ocultos por Gestión de Mesas, Facturación Electrónica ARCA ni Tienda Delivery**:

| Plan | Precio Mensual | Precio Anual (2 meses gratis) | Cupos Incluidos | Ideal para |
|---|---|---|---|---|
| **Starter Free** | **$0 / mes** *(Gratis para siempre)* | **$0 / año** *(Sin tarjeta)* | 1 sucursal · 5 mesas · 15 platos · 2 usuarios | Foodtrucks, cafés chicos y locales que arrancan gratis con carta QR |
| **Pro *(Más elegido)*** | **$54.900 / mes** | **$549.000 / año** ($45.750/mes) | 1 sucursal · 40 mesas · 200 platos · 12 usuarios · 1.500 consultas IA/mes | Restaurantes, bistrós y pizzerías con servicio completo en mesas |
| **Enterprise** | **$114.900 / mes** | **$1.149.000 / año** ($95.750/mes) | Hasta 25 sucursales · 300 mesas · 2.000 platos · 100 usuarios · 15.000 consultas IA/mes | Grupos gastronómicos, patios cerveceros y franquicias multi-sede |

> **Starter Free** es $0 para siempre (sin tarjeta ni vencimiento). Los planes **Pro** y **Enterprise** incluyen **14 días de prueba gratuita** con alta instantánea desde `/saas`. Para cambiar de plan, el administrador envía una solicitud desde **Admin → Mi Plan & Suscripción** y el **Owner SaaS** la confirma antes de aplicar el cambio.

---

## 2. Aplicaciones del Ecosistema SIBERICA

SIBERICA funciona con aplicaciones web independientes y **PWA instalables** en celulares, tablets y PC:

1. **Portal Comercial & Registro (`/saas`):** Presentación de planes, comparativa de módulos, calculadora mensual/anual y alta autogestionada en 3 pasos con verificación de correo de 6 dígitos.
2. **Carta Digital QR (`/qr/<token>`):** Experiencia del comensal en su mesa desde el navegador del celular (sin descargar apps ni ocupar memoria).
3. **Panel Admin & Caja (`/admin`):** Gestión completa del negocio: indicadores KPI en vivo, carta, combos, stock por unidad, salones, mesas, QR imprimibles, equipo, caja, facturación ARCA, reservas, reseñas Google Maps, delivery y promos.
4. **App Móvil de Mozos (`/waiter`):** Interfaz optimizada para celular con pestañas rápidas (`Pedidos`, `Mesas`, `Avisos`) para operar caminando por el salón.
5. **Monitor de Cocina y Barra KDS (`/kitchen`):** Pantalla en tiempo real con alerta sonora, tiempos de espera y filtros por estación (`Cocina` / `Barra`).
6. **Canales Públicos sin Comisiones:**
   - **Tienda Online Delivery y Retiro (`/pedir/<slug>`):** Pedidos directos de clientes sin comisiones de apps externas.
   - **Reservas Online Públicas (`/reservar/<slug>`):** Reservas de mesas conectadas al salón desde un link o QR en la puerta.
7. **Consola Global Owner (`/owner`):** Exclusiva del operador SaaS para administrar locales clientes, planes, aprobaciones, facturación B2B, configuración por restaurante de IA (Gemini u Ollama local) y monitoreo técnico.

---

## 3. Detalle de Todas las Funcionalidades por Área

### A. Carta Digital QR, Variantes y Atención en Mesa
*Disponible en todos los planes (Variantes/Modificadores desde **Pro**).*
- **Carta QR por mesa:** Cada mesa tiene un código QR único imprimible desde Admin. Al escanearlo, el comensal ve categorías, platos, fotos, alérgenos, tiempo estimado y precios en ARS. En Starter Free incluye una insignia discreta en el pie que potencia la visibilidad del ecosistema.
- **Agotado Automático en vivo (Pro y Enterprise):** Cuando el stock por unidad de un plato o bebida llega a `0`, se pausa automáticamente en la Carta QR y Tienda Delivery para evitar pedidos que no se pueden despachar (y vuelve a activarse al reponer stock).
- **Variantes, modificadores y combos armables:** Permití configurar tamaños (*Chica / Grande*), puntos de cocción, guarniciones o combos con descuento automático por unidad de cada componente seleccionado (desde plan **Pro**).
- **Pedidos a la mesa y avisos al mozo:** El cliente envía su pedido directo o toca botones rápidos de **Llamar al mozo**, **Pedir la cuenta** o **Solicitar cubiertos/servilletas**.
- **Mozo IA en la mesa (Pro y Enterprise):** Asistente conversacional que conoce toda la carta del local, ingredientes y alérgenos; responde dudas en segundos, recomienda platos según gustos/restricciones y arma el carrito sugerido.

### B. Cobro Autogestionado en Mesa + Encuesta Relámpago y Google Maps
*Disponible desde plan **Pro**.*
- **Checkout QR con Mercado Pago:** Desde `/qr`, el cliente puede pagar la **cuenta completa**, **dividir en partes iguales** (entre 2 a 20 personas) o **seleccionar los ítems que consumió**, sumar propina y abonar por Mercado Pago.
- **Confirmación automática vía Webhook:** Al acreditarse el pago en Mercado Pago, SIBERICA marca automáticamente el pedido/mesa como pagado y notifica a Caja y Mozos en tiempo real.
- **Encuesta Relámpago 1★ a 5★:** Al pagar o cerrar la cuenta en mesa aparece una pregunta de 1 toque (*"¿Cómo estuvo tu experiencia?"*):
  - **4 o 5 estrellas:** Invita al comensal a publicar su reseña directa en **Google Maps** con un botón.
  - **1 a 3 estrellas:** Guarda el comentario de forma privada y dispara una **alerta inmediata al Admin y Encargado** para resolver el problema antes de que se transforme en una mala reseña pública.

### C. Operación de Salón (`/waiter`) y Monitor de Cocina KDS (`/kitchen`)
*Disponible desde plan **Pro**.*
- **App Mozos diseñada para celular:** Pestañas inferiores/superiores claras para no scrollear entre decenas de mesas antes de ver los pedidos activos.
- **Comanda manual en mesa o mostrador:** Tomá pedidos directamente para una mesa o para **MOSTRADOR / Take-away** sin esperar al QR.
- **Edición, traspaso y unión de mesas:** Modificá cantidades o notas de pedidos activos, **mové** todos los pedidos de una mesa a otra si el cliente cambia de ubicación y **uní o separá mesas** para grupos grandes.
- **KDS Cocina y Barra en tiempo real:** Cada plato se enruta automáticamente a **Cocina** o **Barra**. Los cocineros ven tiempo transcurrido, notas especiales y avanzan estados (`Recibido → Aceptado → En preparación → Listo → Entregado`) con aviso instantáneo al mozo.

### D. Caja Registradora, Medios de Pago, POSNET y Facturación Electrónica ARCA/AFIP
*Disponible desde plan **Pro** (Starter incluye marca básica Cobrado/Pendiente sin caja fiscal).*
- **Apertura y Arqueo de Caja por Sucursal/Turno:** Abrí turnos por caja, registrá ingresos/egresos manuales (proveedores, retiros) y cerrá con arqueo ciego o declarado.
- **Cobro combinado y POSNET externo:** Cobrá una misma cuenta combinando Efectivo, Tarjeta Débito/Crédito (acreditada en tu terminal POSNET / Mercado Pago Point / Payway física), Transferencia y Mercado Pago QR.
- **Facturación Electrónica Real ARCA/AFIP (WSFEv1):** Cargando tu CUIT, Punto de Venta, certificado `.crt` y clave privada `.key` en **Admin → Caja & Facturación**, el sistema firma el Ticket de Acceso (WSAA) y emite **Factura A, Factura B, Factura C** y **Notas de Crédito A/B/C** (con comprobante asociado `CbtesAsoc` obligatorio por normativa AFIP) con **CAE oficial** y fecha de vencimiento. Si faltan certificados o CUIT, el sistema bloquea la emisión fiscal (nunca genera datos simulados ni CAE falso) y solo permite emitir **Ticket X (Interno No Fiscal)**.
- **Ticket X interno:** Emisión rápida de comprobantes no fiscales cuando corresponda.
- **Cierres X/Z y Paquete para el Contador:** Generá Cierres X parciales y Cierres Z diarios, exportá el **Libro IVA Ventas en CSV** compatible con Excel y descargá el **Paquete Contable `.zip`** mensual (Libro IVA + Movimientos de Caja + Cierres X/Z + Resumen).
- *Detalle técnico y comercial completo en:* `docs/Guia_Facturacion_SaaS_y_ARCA_SIBERICA.html`.

### E. Hardware: Impresoras Térmicas ESC/POS
*Impresión Térmica disponible desde plan **Pro**.*
- **Impresión de Comandas y Tickets Fiscales (58mm y 80mm):** Soporta tres modalidades según tu hardware:
  1. **Red Local TCP/IP (Puerto 9100):** Envío directo desde el servidor a impresoras Ethernet/Wi-Fi en Cocina o Barra.
  2. **USB Directo (WebUSB):** Impresión directa desde Chrome/Edge sin drivers adicionales.
  3. **Impresión del Navegador:** Compatibilidad universal con cualquier impresora térmica instalada en Windows/macOS.

### F. Indicadores de Gestión (KPIs) y Control Simple de Stock por Unidad
*KPIs en vivo (`Inicio & Resumen`) disponibles en **todos los planes**; Análisis IA y Control de Stock desde plan **Pro**.*
- **Tablero KPI desbloqueado desde el día uno:** Todos los restaurantes ven ventas del día, ticket promedio, pedidos activos, rendimiento horario y alertas operativas apenas ingresan en **Admin → Inicio & Resumen**. Con **Pro** y **Enterprise** sumás el **Consultor IA** y **Mozo IA** en Carta QR.
- **Stock simple por unidad (bebidas, botellas, postres, platos):** Activá el control numérico por unidad directamente sobre los platos que lo necesiten, definí stock actual y **alerta de mínimo**. Al aceptarse un pedido en salón/QR/delivery, **descuenta unidades automáticamente**; si se cancela o rechaza, **repone automáticamente**, y si llega a `0` pausa el plato en vivo.

### G. Importador de Carta por Foto, PDF o CSV con IA
*Disponible desde plan **Pro**.*
- **Migración sin fricción en 30 segundos:** Sacale una foto a tu carta impresa, subí un PDF o pegá un archivo CSV/Excel. La IA extrae automáticamente categorías, platos, descripciones, ingredientes, alérgenos y precios en una vista previa editable antes de guardarlos en tu carta.

### H. Reservas + Google Maps, ¡Quiero Comer!, Delivery Propio y WhatsApp $0
*Presencia opcional en `¡Quiero Comer!` y botón nativo WhatsApp `wa.me` ($0) disponibles en todos los planes operativos; Flash Happy Hour, Reservas, Google Maps Shield, Tienda Delivery y Promociones desde **Pro**.*
- **Reservas & Reputación Google Maps Unificados (`/reservar/:slug`):** Agenda de mesas con asignación y link público de reservas, unida a la encuesta 1★–5★ y escudo de reseñas Google Maps en la misma sección.
- **Vidriera opcional ¡Quiero Comer! (`/comer`):** Si el local lo desea, activa su presencia desde **Admin → Salones & Mesas** para mostrar dirección, horarios, promociones y mesas libres sin recargar el encabezado operativo diario.
- **Flash Happy Hour Automático + Reserva 1-Clic ("Voy Ahora"):** En horas valle configurables (desde **Pro**), si la ocupación del salón cae debajo del umbral definido, SIBERICA activa automáticamente una promo flash para atraer clientes cercanos sin comisiones.
- **Tienda Delivery y Retiro (`/pedir/:slug`) + Promociones y Cupones:** Tu propia web de pedidos directos con zonas de envío, tarifas diferenciadas, cupones de descuento, Happy Hour programado y seguimiento en vivo con **0% de comisión por venta**.
- **Email Transaccional + WhatsApp Gratis ($0 vía `wa.me`):** Confirmaciones de pedidos, avisos de reservas y envío de tickets digitales por **Email (SMTP)** o botones directos a **WhatsApp Web (`wa.me`)** desde el celular o PC del cajero a **costo $0** (sin APIs ni abonos externos de Meta).

### I. Carta en Caché Local y Actualización Automática Silenciosa PWA
*Disponible en **todos los planes**.*
- **Carta en caché local sin cortes:** Los clientes y mozos mantienen el menú y precios accesibles en el dispositivo ante microcortes de internet para continuar consultando precios sin pantallas en blanco.
- **Actualización automática transparente:** Cuando el sistema publica una nueva versión y el equipo está conectado, la app se actualiza de forma automática y muestra siempre el número de versión vigente sin cartelitos molestos que interrumpan el servicio.

### J. Seguridad Multi-Tenant, Auditoría Antifraude y Resguardo de Datos
- **Aislamiento reforzado en base de datos (PostgreSQL RLS) + Cifrado AES-256-GCM:** Cada restaurante está aislado mediante Row-Level Security en PostgreSQL más sesión JWT HttpOnly y protección CSRF. Los certificados `.key` de ARCA y tokens de Mercado Pago se almacenan cifrados con AES-256-GCM.
- **Escudo Anti-Fraude en Salón y Autogestión de Contraseña:** Validación obligatoria de PIN de mozo/encargado y tokens HMAC en flujos sensibles, más recuperación de clave autogestionada por email con enlace de un solo uso sin depender de soporte.
- **Auditoría Antifraude y Portabilidad:** **Admin → Auditoría Antifraude** muestra únicamente alertas operativas de valor para el dueño (anulaciones, descuentos especiales, notas de crédito) y permite exportar la base completa en JSON portable en 1 clic. Los reportes técnicos de errores quedan separados en la consola `/owner`.

---

## 4. Primeros Pasos Recomendados al Contratar SIBERICA

1. **Registrate en `/saas`** eligiendo **Starter Free ($0 para siempre)** o activando **14 días de prueba gratis en Pro / Enterprise** y verificá el código enviado a tu correo.
2. **Cargá tu carta en segundos** desde **Admin → Carta & Precios → Importar Carta con IA** (foto, PDF o planilla CSV).
3. **Configurá tus mesas y descargá los QR** en **Admin → Salones & Mesas**.
4. **Habilitá cobros y facturación** en **Admin → Caja & Facturación** y **Admin → Pagos Digitales (Mercado Pago)**.
5. **Creá los usuarios de tu equipo** (*Mozo* y *Cocina*) en **Admin → Equipo** y compartiles los links directos `/waiter` y `/kitchen` para instalarlos como app en sus celulares o tablets.
