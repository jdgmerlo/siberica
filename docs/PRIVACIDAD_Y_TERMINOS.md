# Política de Privacidad y Términos y Condiciones de Uso — SIBERICA

Última actualización: Diciembre 2026

---

## Parte I — Política de Privacidad y Protección de Datos Personales

### 1. Marco normativo aplicable
El tratamiento de datos personales en la plataforma **SIBERICA** se rige por la **Ley N.º 25.326 de Protección de los Datos Personales** de la República Argentina, su Decreto Reglamentario 1558/2001, las disposiciones de la **Agencia de Acceso a la Información Pública (AAIP)** y, cuando resulte aplicable por el domicilio del titular de los datos, los principios del **Reglamento General de Protección de Datos (RGPD / GDPR)** de la Unión Europea.

### 2. Roles de tratamiento: Responsable vs. Encargado
- **Respecto de los administradores, dueños de locales, mozos y cocineros (usuarios de cuenta SaaS):** SIBERICA actúa como **Responsable del Tratamiento** de sus datos de acceso, facturación de suscripción y auditoría operativa.
- **Respecto de los comensales, reservantes y clientes de delivery de cada local gastronómico:** El restaurante adherido es el **Responsable del Tratamiento** ante sus clientes, y SIBERICA actúa exclusivamente como **Encargado del Tratamiento**, procesando pedidos, reservas, fila virtual y consultas únicamente según las instrucciones operativas del restaurante y mediante aislamiento estricto por local (*PostgreSQL Row-Level Security*).

### 3. Categorías de datos tratados y finalidad
1. **Personal del restaurante:** Nombre visible, correo electrónico corporativo, rol operativo (`restaurant_admin`, `waiter`, `kitchen`), hash irreversible de contraseña y PIN operativo (`scrypt`), registros de auditoría antifraude y apertura/cierre de caja.
2. **Comensales y clientes finales:** Nombre o alias de pedido, teléfono/WhatsApp para confirmaciones o recordatorios, dirección de entrega únicamente en pedidos de delivery y mensajes dentro de la sesión QR activa.
3. **Facturación electrónica ARCA/AFIP y pagos digitales:** Razón social, CUIT/DNI y condición fiscal del receptor cuando el local emite comprobantes electrónicos WSFEv1. SIBERICA **no almacena números completos ni códigos CVV de tarjetas de crédito o débito**; los cobros digitales se delegan a **Mercado Pago** mediante enlaces oficiales y verificación de webhooks firmados.

### 4. Conservación y plazos de retención
- Los registros técnicos de errores y auditoría operativa se depuran periódicamente conforme a la ventana de retención configurada (por defecto **90 días**).
- Los datos comerciales y comprobantes fiscales emitidos por cada establecimiento se conservan mientras permanezca activa la cuenta del restaurante o durante los plazos legales exigidos por la normativa tributaria argentina vigente (ARCA/AFIP y Código Civil y Comercial).
- Las sesiones QR de mesa caducan automáticamente tras el cierre de la mesa o el vencimiento configurado.

### 5. Subencargados y transferencias internacionales
Para prestar determinadas funcionalidades opcionales, pueden intervenir proveedores tecnológicos bajo contratos de confidencialidad y medidas de seguridad equivalentes:
- **Mercado Pago (MercadoLibre S.R.L.):** Procesamiento de cobros QR en mesa y suscripciones SaaS.
- **Proveedores SMTP / Correo transaccional (Resend, Brevo o servidor SMTP propio):** Envío de códigos de verificación, alertas y comprobantes digitales.
- **Motores de Inteligencia Artificial:** Según la configuración elegida por el Owner para cada restaurante, las consultas al asistente gastronómico pueden enviarse a **Google Gemini API** (modo Nube) o procesarse íntegramente en el servidor local del establecimiento (**Modo IA Local / Ollama**, sin envío de datos a internet).

### 6. Medidas de seguridad técnicas y organizativas
- Cifrado en reposo **AES-256-GCM** para credenciales fiscales (`.crt` / `.key` de ARCA/AFIP), tokens de Mercado Pago y credenciales SMTP/WhatsApp.
- Aislamiento lógico multitenant mediante políticas **Row-Level Security (RLS)** en PostgreSQL con separación de roles (usuario de migración vs. usuario operativo DML sin privilegios DDL).
- Tokens de sesión firmados con HMAC-SHA256, expiración acotada y **revocación inmediata** ante cierre de sesión, cambio o restablecimiento de contraseña y baja de personal.
- Protección frente a redirecciones abiertas, falsificación de solicitudes y acceso a redes internas (anti-SSRF).

### 7. Derechos del titular de los datos (Derechos ARCO)
Conforme a los artículos 14 a 16 de la **Ley 25.326** y los artículos 15 a 22 del **GDPR**, el titular de los datos puede ejercer gratuitamente los derechos de **Acceso, Rectificación, Actualización, Supresión, Oposición y Portabilidad**:
- **Comensales / clientes de un restaurante:** Deben dirigir su solicitud directamente al restaurante responsable donde realizaron su consumo o reserva.
- **Titulares de cuentas de restaurantes:** Pueden actualizar sus datos desde el panel de administración o solicitar la baja y eliminación de registros escribiendo al correo de soporte configurado por el operador de la plataforma.

> *El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto conforme lo establecido en el artículo 14, inciso 3 de la Ley N.º 25.326. La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N.º 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.*

---

## Parte II — Términos y Condiciones de Uso de SIBERICA

### 1. Objeto y alcance del servicio
SIBERICA es una plataforma SaaS de gestión gastronómica integral (carta QR, toma de pedidos de salón y delivery, monitor de cocina KDS, caja, reservas e integración fiscal ARCA/AFIP). El acceso implica la aceptación íntegra de los presentes términos.

### 2. Cuentas, seguridad y uso autorizado
- El establecimiento contratante es responsable de la veracidad de los datos ingresados, la custodia de sus contraseñas, PINs operativos y certificados digitales ARCA/AFIP (`.crt` y `.key`).
- Queda prohibido utilizar la plataforma para fines ilícitos, intentar eludir el aislamiento entre locales, realizar escaneos automatizados no autorizados o cargar contenido malicioso o engañoso en cartas o descripciones.

### 3. Responsabilidad fiscal y facturación electrónica ARCA/AFIP
- La emisión de comprobantes fiscales (Facturas A/B/C y Notas de Crédito) requiere obligatoriamente que el restaurante cargue sus propios certificados digitales emitidos por **ARCA/AFIP** y verifique su CUIT, Punto de Venta y condición tributaria.
- SIBERICA actúa como herramienta de software de comunicación con WSAA/WSFEv1 y **no asume responsabilidad tributaria ni contable** por errores de categorización impositiva, vencimiento de certificados digitales o declaraciones juradas del contribuyente.

### 4. Planes, suscripciones y disponibilidad
- Las funcionalidades habilitadas dependen del plan contratado (*Starter*, *Pro* o *Enterprise*).
- La plataforma implementa medidas de continuidad operativa y modo de contingencia local, sin perjuicio de mantenimientos programados o caídas externas de servicios de terceros (ARCA/AFIP, pasarelas de pago o proveedores de conectividad).

### 5. Propiedad intelectual y jurisdicción
El código fuente, diseño de interfaz, marca y arquitectura de SIBERICA pertenecen a su titular. Los restaurantes conservan la titularidad plena sobre sus cartas, recetas, imágenes, clientes y datos comerciales. Toda controversia derivada del uso de la plataforma se someterá a las leyes y tribunales ordinarios competentes de la República Argentina, salvo disposición imperativa en contrario.
