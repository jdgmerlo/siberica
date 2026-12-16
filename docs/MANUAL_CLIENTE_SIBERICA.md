# Manual Completo para Clientes — SIBERICA SaaS Gastronómico

Bienvenido a **SIBERICA**, la plataforma integral multi-tenant diseñada específicamente para bares, cafés, bistrós, pizzerías, restaurantes y franquicias gastronómicas de Argentina.

Este manual explica **qué hace cada módulo y funcionalidad del sistema**, cómo se operan en el día a día y **en qué plan está disponible cada herramienta**.

---

## 1. Planes y Precios Competitivos (Argentina · ARS)

SIBERICA ofrece **27 módulos integrados por nivel**, sin cobrar extras ocultos por Gestión de Mesas, Facturación Electrónica ARCA ni Tienda Delivery:

| Plan | Precio Mensual | Precio Anual (2 meses gratis) | Cupos Incluidos | Qué suma cada nivel |
|---|---|---|---|---|
| **Starter Free** | **$0 / mes** *(Gratis para siempre)* | **$0 / año** *(Sin tarjeta)* | 1 sucursal · 5 mesas · 15 platos · 2 usuarios | Carta Digital QR sin vencimiento, Caché Offline, Auditoría básica y presencia gratuita en **SIBERICA Go (`/go`)**. |
| **Pro *(Más elegido)*** | **$54.900 / mes** | **$549.000 / año** ($45.750/mes) | 1 sucursal · 40 mesas · 200 platos · 12 usuarios · 1.500 consultas IA/mes | **24 módulos**: Salón + Mozos, KDS Cocina/Barra, **Ofertas Flash en Vivo** (countdown + cupo), ARCA A/B/C + NC, Checkout QR Mercado Pago dividido, Stock por unidad + Agotado Automático, Reservas (`/reservar`) + Escudo Google Maps, Tienda Delivery 0% (`/pedir`), Combos, Mozo IA, Importador IA, PIN antifraude y WhatsApp `$0`. |
| **Enterprise** | **$114.900 / mes** | **$1.149.000 / año** ($95.750/mes) | Hasta 25 sucursales · 300 mesas · 2.000 platos · 100 usuarios · 15.000 consultas IA/mes | **Los 27 módulos**: Todo Pro **+** **SIBERICA Brain** (*Piloto Automático Operativo de 4 pilares*), **Pulso Móvil Ejecutivo (`/pulso`)**, **Resumen Nocturno WhatsApp (`$0` en Caja al finalizar el día)** y **Multi-Sucursal** centralizada. |

> **Starter Free** es $0 para siempre (sin tarjeta ni vencimiento). Los planes **Pro** y **Enterprise** incluyen **14 días de prueba gratuita** con alta instantánea desde `/saas`. Para cambiar de plan, el administrador envía una solicitud desde **Admin → Mi Plan & Suscripción** y el **Owner SaaS** la confirma antes de aplicar el cambio.

---

## 2. Aplicaciones del Ecosistema SIBERICA

SIBERICA funciona con aplicaciones web independientes y **PWA instalables** en celulares, tablets y PC:

1. **Portal Comercial & Registro (`/saas`):** Presentación de planes, comparativa de 27 módulos, calculadora ROI y alta autogestionada en 3 pasos con verificación de correo de 6 dígitos.
2. **Carta Digital QR (`/qr/<token>`):** Experiencia del comensal en mesa desde el navegador del celular (sin bajar apps), con **Ofertas Flash en vivo**, **Mozo IA** y Checkout QR Mercado Pago.
3. **Panel Admin, Caja & SIBERICA Brain (`/admin`):** Gestión completa del negocio: indicadores KPI en vivo, carta, combos, stock por unidad, Ofertas Flash, salones, mesas QR, equipo, caja, facturación ARCA, reservas, reseñas Google Maps, delivery y la sección dedicada **SIBERICA Brain** (*Enterprise*).
4. **App Móvil de Mozos (`/waiter`):** Interfaz optimizada para celular con pestañas rápidas (`Pedidos`, `Mesas`, `Avisos`), incluyendo el estado **Mirando carta** cuando un comensal escanea el QR.
5. **Monitor de Cocina y Barra KDS (`/kitchen`):** Pantalla en tiempo real con alerta sonora, tiempos de espera, demora dinámica regulada por SIBERICA Brain y filtros por estación (`Cocina` / `Barra`).
6. **Pulso Móvil Ejecutivo (`/pulso`) — *Exclusivo Enterprise*:** App instalable en el celular del dueño para consultar en vivo ventas vs. semana pasada, plata real en caja, alertas antifraude y lista de faltantes.
7. **Canales Públicos sin Comisiones:**
   - **SIBERICA Go (`/go`):** Radar gastronómico GPS con locales abiertos, **mesas libres en vivo**, **Ofertas Flash en Vivo** y reserva en 1 clic (`Voy Ahora`).
   - **Tienda Online Delivery y Retiro (`/pedir/<slug>`):** Pedidos directos sin comisiones de apps externas, con zonas de envío y cupones.
   - **Reservas Online Públicas (`/reservar/<slug>`):** Reservas conectadas al mapa del salón.
8. **Consola Global Owner (`/owner`):** Exclusiva del operador SaaS para administrar locales clientes, planes, aprobaciones, facturación B2B, configuración por restaurante de IA y monitoreo técnico.

---

## 3. Detalle de Todas las Funcionalidades por Área

### A. SIBERICA Brain — Piloto Automático Operativo (*Exclusivo Plan Enterprise*)
Ubicado en su sección independiente **Admin → SIBERICA Brain**, permite que el restaurante se autorregule en **Modo Sugerencia** (propone y espera 1 clic) o **Modo Piloto Automático** (ejecuta solo dentro de tus límites):

1. **Pilar 1 — Salón + QR Inteligente:**
   - Al escanear el QR de una mesa libre, SIBERICA la marca como **Mirando carta** (ámbar) en `/waiter` y `/admin`.
   - Cuando el comensal confirma su primer pedido, pasa automáticamente a **Ocupada**.
   - Si pasaron *N minutos* (configurable, ej. 15 min) sin pedido ni interacción del mozo, la mesa vuelve a **Disponible** automáticamente por timeout para no trabar la rotación ni la disponibilidad en **SIBERICA Go**.
2. **Pilar 2 — Escudo Anti-Colapso KDS:**
   - Monitorea la cola real de comandas activas en `/kitchen`.
   - Cuando se supera el umbral definido (ej. ≥ 8 comandas pendientes/en preparación), ajusta automáticamente la demora estimada visible en **Carta QR (`/qr`)** y **Tienda Online (`/pedir`)** y registra una alerta; al descomprimirse la cocina, normaliza el tiempo solo.
3. **Pilar 3 — Escudo de Márgenes + Ofertas Flash Anti-Merma Autónomas:**
   - Vigila el costo actualizado de insumos vs. precio de venta y avisa/protege el margen objetivo por plato.
   - Si detecta stock de rotación o baja ocupación en turno, lanza o sugiere **Ofertas Flash con tope de margen protegido** (nunca vende por debajo del piso mínimo configurado por el dueño).
4. **Pilar 4 — Bitácora del Cerebro (Control 1-Clic):**
   - Cada decisión queda auditada con fecha/hora, pilar, motivo cuantitativo (*"11 comandas en cola > umbral 8"*) e impacto.
   - Incluye botón directo para **Aprobar** (en modo sugerencia), **Deshacer en 1 clic** (revierte estado de mesa, demora o pausa oferta flash) o **Pausar el cerebro / un pilar individual** al instante.

### B. Ofertas Flash en Vivo & Flash Happy Hour (*Planes Pro y Enterprise*)
- **Ofertas Flash con reloj y cupo limitado:** Creá promociones relámpago (*ej. "Combo Burger + Pinta -30% · 12 cupos · vence 21:30"*) desde **Admin → Ofertas Flash** y publicalas simultáneamente en **SIBERICA Go (`/go`)**, **Carta QR (`/qr`)** y **Tienda Online (`/pedir`)**.
- **Descuento automático de cupos:** Cada pedido resta un cupo en tiempo real; al agotarse los cupos o vencer el reloj, la oferta desaparece sola.
- **Flash Happy Hour Automático por baja ocupación:** Si el salón está abierto y por debajo del % configurado (ej. ≤ 35%), SIBERICA publica un aviso en `/go` con botón de reserva en 1 clic (`Voy Ahora`).

### C. Pulso Móvil Ejecutivo (`/pulso`) & Resumen Nocturno WhatsApp en Caja (*Exclusivo Plan Enterprise*)
- **App en vivo para el dueño (`/pulso`):** Accesible directo desde el celular del dueño para ver al instante ventas del día vs. mismo día de la semana pasada, distribución por medio de pago (Efectivo, Mercado Pago, Tarjeta, Transferencia), arqueo real, alertas antifraude (anulaciones/descuentos) y productos en mínimo de stock.
- **Resumen Nocturno en 30s por WhatsApp (`$0` desde Caja):** Al finalizar el día en **Admin → Caja** (desde el botón **Finalizar Día · Enviar WhatsApp** o activando la opción al **Cerrar Caja**), se abre `wa.me` gratis (`$0` sin API paga) precargado con el número de WhatsApp del registro (editable a cualquier teléfono) y el resumen ejecutivo completo listo para enviar.

### D. Carta Digital QR, Variantes y Atención en Mesa
*Disponible en todos los planes (Variantes/Modificadores desde **Pro**).*
- **Carta QR por mesa:** Cada mesa tiene un código QR único imprimible desde Admin. Al escanearlo, el comensal ve categorías, platos, fotos, alérgenos, tiempo estimado (dinámico si Enterprise usa SIBERICA Brain), **Ofertas Flash activas** y precios en ARS. En Starter Free incluye una insignia discreta en el pie que potencia el ecosistema.
- **Agotado Automático en vivo (Pro y Enterprise):** Cuando el stock por unidad de un producto llega a `0`, se pausa automáticamente en Carta QR, Tienda Delivery y **SIBERICA Go** (y vuelve a activarse al reponer stock).
- **Variantes, modificadores y combos armables:** Configurá tamaños (*Chica / Grande*), puntos de cocción, guarniciones o combos con descuento automático por unidad de cada componente (desde **Pro**).
- **Pedidos a la mesa y avisos al mozo:** El cliente envía su pedido directo o toca botones rápidos de **Llamar al mozo** o **Pedir la cuenta**.
- **Mozo IA en la mesa (Pro y Enterprise):** Asistente conversacional que conoce toda la carta, ingredientes y alérgenos; responde dudas en segundos, recomienda maridajes y arma el carrito sugerido.

### E. Cobro Autogestionado en Mesa + Encuesta Relámpago y Google Maps
*Disponible desde plan **Pro**.*
- **Checkout QR con Mercado Pago:** Desde `/qr`, el cliente puede pagar la **cuenta completa**, **dividir en partes iguales** (entre 2 a 20 personas) o **seleccionar los ítems que consumió**, sumar propina y abonar por Mercado Pago.
- **Confirmación automática vía Webhook:** Al acreditarse el pago en Mercado Pago, SIBERICA marca automáticamente el pedido/mesa como pagado y notifica a Caja y Mozos en tiempo real.
- **Encuesta Relámpago 1★ a 5★:** Al pagar o cerrar la cuenta en mesa aparece una pregunta de 1 toque (*"¿Cómo estuvo tu experiencia?"*):
  - **4 o 5 estrellas:** Invita al comensal a publicar su reseña directa en **Google Maps**.
  - **1 a 3 estrellas:** Guarda el comentario en privado y dispara una **alerta inmediata al Admin y Encargado** para resolverlo antes de que llegue a Google Maps.

### F. Operación de Salón (`/waiter`) y Monitor de Cocina KDS (`/kitchen`)
*Disponible desde plan **Pro**.*
- **App Mozos diseñada para celular:** Pestañas rápidas (`Pedidos`, `Mesas`, `Avisos`) para no scrollear entre decenas de mesas antes de ver pedidos activos; distingue claramente mesas **Libres**, **Mirando carta**, **Ocupadas** y **Con llamado**.
- **Comanda manual en mesa o mostrador:** Tomá pedidos directamente para una mesa o para **MOSTRADOR / Take-away** sin esperar al QR.
- **Edición, traspaso y unión de mesas:** Modificá ítems o notas de pedidos activos, **mové** pedidos entre mesas y **uní o separá mesas** para grupos grandes.
- **KDS Cocina y Barra en tiempo real:** Cada plato se enruta a **Cocina** o **Barra**. Los cocineros ven tiempo transcurrido, notas especiales y avanzan estados (`Recibido → Aceptado → En preparación → Listo → Entregado`) con aviso instantáneo al mozo.

### G. Caja Registradora, POSNET y Facturación Electrónica ARCA/AFIP
*Disponible desde plan **Pro** (Starter incluye marca básica Cobrado/Pendiente sin caja fiscal).*
- **Apertura y Arqueo de Caja por Sucursal/Turno:** Abrí turnos por caja, registrá ingresos/egresos manuales y cerrá con arqueo por denominación.
- **Cobro combinado y POSNET externo:** Combiná Efectivo, Tarjeta Débito/Crédito (acreditada en tu terminal física), Transferencia y Mercado Pago QR.
- **Facturación Electrónica Real ARCA/AFIP (WSFEv1):** Cargando tu CUIT, Punto de Venta, certificado `.crt` y clave privada `.key`, el sistema firma WSAA y emite **Factura A, Factura B, Factura C** y **Notas de Crédito A/B/C** (con `CbtesAsoc` obligatorio) con **CAE oficial**. Si faltan certificados, bloquea la emisión fiscal sin simular CAE y permite **Ticket X (Interno No Fiscal)**.
- **Cierres X/Z y Paquete Contable `.zip`:** Descargá Libro IVA Ventas en CSV, movimientos, cierres X/Z y resumen en 1 clic.

### H. Hardware: Impresoras Térmicas ESC/POS
*Disponible desde plan **Pro**.*
- **Impresión 58mm y 80mm:** Red local TCP/IP (Puerto 9100), USB directo (WebUSB) e impresión universal del navegador.

### I. Indicadores (KPIs), Stock por Unidad e Importador IA
- **KPIs en vivo (`Inicio & Resumen`):** Desbloqueado en **todos los planes**; Consultor IA y Mozo IA desde **Pro**.
- **Stock simple por unidad (`Pro` y `Enterprise`):** Stock numérico en bebidas/platos con descuento automático al aceptar, reposición al cancelar, alerta de mínimo y **Agotado Automático en 0**.
- **Importador de Carta por Foto, PDF o CSV con IA (`Pro` y `Enterprise`):** Digitalizá tu carta impresa en 30 segundos en vista previa editable.

### J. SIBERICA Go (`/go`), Reservas (`/reservar`), Delivery 0% (`/pedir`) y WhatsApp $0
- **SIBERICA Go (`/go`):** Radar GPS opcional con OpenStreetMap, locales abiertos, mesas libres, **Ofertas Flash en Vivo** y botón `Voy Ahora`.
- **Reservas Online (`/reservar/:slug`) + Escudo Google Maps (`Pro+`):** Agenda unificada de mesas con link público y resguardo de reputación.
- **Tienda Delivery y Retiro (`/pedir/:slug`) (`Pro+`):** Pedidos directos **0% comisión**, zonas de envío, promos, cupones y **Ofertas Flash**.
- **Email SMTP + WhatsApp Gratis `$0` (`wa.me`):** Confirmaciones y comprobantes sin abonos ni API paga de Meta.

### K. Caché Offline, Actualización PWA, Seguridad RLS y Auditoría Antifraude
- **Caché local del menú y PWA silenciosa:** Disponible en **todos los planes**.
- **Aislamiento PostgreSQL RLS + Cifrado AES-256-GCM + PIN Rápido Antifraude:** Protección estricta por sucursal/local, autorización de supervisor en anulaciones/notas de crédito, exportación JSON portable en 1 clic y auditoría antifraude enfocada al dueño.

---

## 4. Primeros Pasos Recomendados al Contratar SIBERICA

1. **Registrate en `/saas`** eligiendo **Starter Free ($0 para siempre)** o activando **14 días de prueba gratis en Pro / Enterprise** y verificá el código enviado a tu correo.
2. **Cargá tu carta en segundos** desde **Admin → Carta & Precios → Importar Carta con IA** (foto, PDF o planilla CSV).
3. **Configurá tus mesas y descargá los QR** en **Admin → Salones & Mesas**.
4. **Activá tus Ofertas Flash en Vivo (Pro/Enterprise)** y, si contrataste **Enterprise**, configurá **SIBERICA Brain** y abrí **Pulso Móvil (`/pulso`)** en tu celular.
5. **Creá los usuarios de tu equipo** (*Mozo* y *Cocina*) en **Admin → Equipo** y compartiles los links directos `/waiter` y `/kitchen`.
