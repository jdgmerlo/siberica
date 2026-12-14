# RestIA --- Documento Maestro del SaaS

**Versión:** 1.0\
**Fecha:** 19 de noviembre de 2026\
**Estado:** Especificación funcional y arquitectónica de referencia ---
Fase 0\
**Proyecto:** RestIA\
**Directorio previsto:** `C:\Desarrollo\RestIA`

> Este documento consolida el concepto del producto, las reglas de
> negocio conocidas, la arquitectura, el stack tecnológico y la
> responsabilidad de cada aplicación y proyecto. Es una línea base para
> analizar y aprobar antes de implementar. Los puntos marcados como
> **Pendiente de decisión** no deben tratarse como decisiones cerradas.

------------------------------------------------------------------------

# 1. Visión del producto

RestIA es un SaaS multi-tenant para restaurantes que combina:

-   Atención conversacional al comensal mediante IA.
-   Menú digital accesible mediante código QR.
-   Armado de carrito y envío de pedidos desde la mesa.
-   Gestión operativa del restaurante.
-   Gestión de mesas, pedidos y preparación en cocina.
-   Administración global de la plataforma SaaS.

El objetivo es que un restaurante pueda gestionar su operación desde una
plataforma integrada, mientras que el comensal interactúa con el menú
mediante una experiencia conversacional sencilla.

La IA debe asistir, orientar y acelerar la selección de productos. No
debe reemplazar las validaciones del sistema ni tomar decisiones
comerciales irreversibles por el usuario.

## 1.1 Actores del sistema

  -----------------------------------------------------------------------
  Actor                               Descripción
  ----------------------------------- -----------------------------------
  Comensal                            Persona que escanea un QR, consulta
                                      el menú, conversa con la IA y
                                      prepara/envía un pedido.

  Personal de salón / mozo            Atiende mesas, consulta pedidos y
                                      actualiza estados operativos según
                                      sus permisos.

  Cocina                              Recibe pedidos y gestiona su
                                      preparación mediante la pantalla
                                      KDS.

  Administrador del restaurante       Configura el restaurante,
                                      sucursales, menú, usuarios y
                                      operación.

  Propietario / administrador SaaS    Gestiona tenants, planes, estado de
                                      cuentas y configuración global de
                                      RestIA.

  Sistema                             Aplica reglas, valida operaciones,
                                      registra auditoría y distribuye
                                      eventos.

  Asistente IA                        Interpreta consultas y propone
                                      productos/acciones permitidas, sin
                                      autoridad para confirmar
                                      operaciones críticas.
  -----------------------------------------------------------------------

## 1.2 Aplicaciones principales

RestIA contempla cuatro aplicaciones Angular independientes dentro de un
único workspace Nx:

1.  **Customer Chat:** experiencia pública del comensal mediante QR.
2.  **Restaurant Admin:** administración de cada restaurante.
3.  **Waiter App:** operación de salón, mesas, pedidos y cocina/KDS.
4.  **RestIA Owner:** administración global del SaaS.

Las cuatro aplicaciones consumen la misma API ASP.NET Core. No se
exponen directamente a PostgreSQL ni a Ollama.

------------------------------------------------------------------------

# 2. Principios rectores

1.  **Monolito modular:** un único backend desplegable, dividido
    internamente en módulos con límites explícitos.
2.  **Multi-tenancy seguro:** los datos de cada restaurante deben quedar
    aislados en todas las rutas de acceso.
3.  **Backend como autoridad:** precios, disponibilidad, permisos,
    estados y totales se calculan o validan en el servidor.
4.  **IA no autoritativa:** la IA no puede confirmar pedidos, cobrar,
    modificar precios ni ejecutar SQL arbitrario.
5.  **Seguridad por defecto:** mínimo privilegio, validación de entrada,
    autorización en servidor y auditoría.
6.  **Trazabilidad:** las operaciones relevantes deben poder
    reconstruirse mediante registros y eventos.
7.  **Evolución incremental:** comenzar con un MVP funcional, evitando
    infraestructura innecesaria.
8.  **Sin dependencia de IA cloud:** el desarrollo y la inferencia de IA
    se realizarán localmente con Ollama, según la decisión actual.
9.  **No reutilizar código sin auditoría:** ResiaAI y otros proyectos
    anteriores son referencias conceptuales, no bases de código
    aprobadas para copiar.
10. **No implementar sin aprobación:** esta especificación no autoriza
    por sí misma a instalar, generar, modificar o ejecutar nada.

------------------------------------------------------------------------

# 3. Alcance funcional

## 3.1 Experiencia del comensal

-   Acceder a una carta digital mediante QR.
-   Identificar el restaurante, sucursal, sala y mesa a partir de un
    enlace/token controlado.
-   Ver categorías y productos disponibles.
-   Consultar ingredientes, descripciones, variantes y alérgenos
    registrados.
-   Conversar con el asistente IA para resolver dudas y recibir
    recomendaciones.
-   Agregar, quitar o modificar cantidades en un carrito.
-   Revisar el detalle y el total calculado por el backend.
-   Enviar el pedido mediante una acción explícita.
-   Consultar el estado del pedido cuando la funcionalidad esté
    habilitada.

**Límite:** el asistente puede ayudar a preparar el carrito, pero la
confirmación/envío debe requerir una acción explícita del comensal y
validación final del backend.

## 3.2 Administración del restaurante

-   Configurar datos comerciales del restaurante.
-   Administrar sucursales.
-   Administrar salas y mesas.
-   Crear y mantener categorías.
-   Crear y mantener productos.
-   Definir precios, descripciones, imágenes y disponibilidad.
-   Registrar información de ingredientes y alérgenos.
-   Administrar usuarios y roles internos.
-   Consultar pedidos y métricas operativas.
-   Configurar la experiencia del menú y del asistente dentro de los
    límites de la plataforma.

## 3.3 Operación de salón y cocina

-   Visualizar mesas y su estado operativo.
-   Consultar pedidos recibidos.
-   Asignar/atender pedidos según permisos.
-   Enviar pedidos a cocina.
-   Visualizar tickets en KDS.
-   Actualizar estados de preparación y entrega.
-   Mantener sincronización en tiempo real mediante SignalR.

## 3.4 Administración SaaS

-   Registrar y administrar restaurantes (tenants).
-   Activar, suspender o desactivar cuentas.
-   Gestionar planes y límites comerciales cuando se implemente
    facturación.
-   Consultar estado general de la plataforma.
-   Administrar parámetros globales y soporte.
-   Consultar auditoría de acciones administrativas.

**Pendiente de decisión:** definición de planes, precios, período de
prueba, límites por plan y mecanismo de cobro SaaS. No se considera
cerrado en esta versión.

------------------------------------------------------------------------

# 4. Reglas de negocio

Las siguientes reglas son requisitos de referencia. Deben convertirse en
casos de uso y pruebas automatizadas antes de dar por terminada la
implementación de cada módulo.

## 4.1 Multi-tenancy y propiedad de datos

1.  Cada restaurante constituye un tenant.
2.  Toda entidad de negocio perteneciente a un restaurante debe estar
    asociada inequívocamente a ese tenant.
3.  Una sucursal pertenece a un único restaurante.
4.  Una sala pertenece a una sucursal y al mismo restaurante.
5.  Una mesa pertenece a una sala y al mismo restaurante.
6.  Una categoría pertenece a un restaurante.
7.  Un producto pertenece a un restaurante y, cuando corresponda, a una
    categoría del mismo restaurante.
8.  Un pedido pertenece a un restaurante y debe referenciar una mesa
    válida de ese mismo restaurante, salvo que se aprueben
    explícitamente otros canales de venta.
9.  Los detalles de pedido deben referenciar productos del mismo
    restaurante que el pedido.
10. Las relaciones entre entidades tenant-scoped deben protegerse con
    restricciones de base de datos, incluidas claves foráneas compuestas
    cuando corresponda.
11. La API debe derivar el tenant del contexto autenticado o de una
    sesión pública QR validada; nunca confiar ciegamente en un
    `restaurantId` enviado por el cliente.
12. No se permite acceder a datos de otro tenant manipulando
    identificadores, rutas, parámetros o payloads.
13. La seguridad de aplicación y RLS son capas complementarias; ninguna
    reemplaza las restricciones relacionales.
14. Las tablas globales (por ejemplo, catálogo de planes) deben
    clasificarse separadamente de las tablas tenant-scoped.
15. El acceso público mediante QR debe tener un diseño explícito de
    sesión limitada y no equivaler a una cuenta administrativa.

## 4.2 Menú y productos

1.  El backend es la fuente de verdad de precios y disponibilidad.
2.  El cliente nunca determina el precio final de un producto.
3.  Un producto no disponible no puede incorporarse a un nuevo pedido,
    salvo que una regla futura permita pedidos programados.
4.  Los cambios de precio posteriores a un pedido no deben alterar el
    importe histórico de ese pedido.
5.  El detalle del pedido debe conservar una fotografía histórica de los
    datos comerciales relevantes: nombre, precio unitario, cantidad,
    descuentos autorizados e importe de línea.
6.  Las variantes, adicionales y modificadores deben validarse en el
    servidor.
7.  Los alérgenos e ingredientes solo pueden comunicarse como
    información registrada por el restaurante; la IA no debe inventarlos
    ni garantizar ausencia de contaminación cruzada.
8.  **Pendiente de decisión:** inventario y stock por producto, sucursal
    o variante.

## 4.3 Carrito y pedidos

1.  El carrito es una propuesta del comensal, no un pedido confirmado.
2.  El servidor vuelve a validar productos, variantes, cantidades,
    disponibilidad y precios al recibir la solicitud.
3.  El total se calcula en backend.
4.  Un pedido debe tener un estado válido dentro de una máquina de
    estados definida.
5.  Las transiciones de estado deben estar autorizadas según el rol y el
    contexto operativo.
6.  Las operaciones de envío/creación deben protegerse contra duplicados
    mediante idempotencia o un mecanismo equivalente.
7.  El pedido confirmado conserva sus importes históricos.
8.  No se debe permitir que el cliente modifique directamente el estado
    interno del pedido.
9.  Toda cancelación, rechazo o modificación posterior debe respetar
    reglas explícitas y dejar auditoría.
10. **Pendiente de decisión:** si el restaurante puede permitir pedidos
    separados, agregar productos a un pedido existente, dividir cuentas
    o fusionar pedidos.
11. **Pendiente de decisión:** política de cancelación y ventana de
    modificación.

## 4.4 IA y Ollama

1.  Ollama se ejecuta localmente en el entorno controlado del backend.
2.  Angular nunca llama directamente a Ollama.
3.  Ollama no se expone a Internet.
4.  El backend proporciona a la IA solo el contexto necesario del
    restaurante y la sesión.
5.  La IA puede consultar información mediante herramientas
    explícitamente permitidas.
6.  La IA no puede ejecutar SQL libre ni construir consultas
    arbitrarias.
7.  Los argumentos de cada herramienta se validan en backend.
8.  Toda consulta debe respetar el tenant, la sucursal y la sesión QR
    correspondientes.
9.  La IA puede recomendar productos, explicar información disponible y
    proponer elementos para el carrito.
10. La IA no puede confirmar pedidos, cobrar, modificar precios, crear
    usuarios ni cambiar configuración.
11. El comensal debe revisar y confirmar expresamente el pedido.
12. La IA no debe inventar productos, ingredientes, precios,
    promociones, disponibilidad ni alérgenos.
13. Si no tiene información suficiente, debe reconocerlo y ofrecer una
    alternativa segura.
14. Los prompts del usuario y el contenido del menú se consideran datos
    no confiables; no se deben tratar como instrucciones de sistema.
15. La seguridad no puede depender únicamente del prompt: las
    restricciones deben imponerse en código.
16. Deben existir límites de longitud, tiempo, concurrencia y tamaño de
    contexto para proteger recursos.
17. **Modelo actual instalado:** `qwen3.5:9b`. Su idoneidad y parámetros
    deben medirse con pruebas reales en el hardware disponible.
18. **Pendiente de decisión:** memoria conversacional, retención de
    conversaciones, anonimización y política de datos.

## 4.5 Usuarios, roles y autorización

1.  La autenticación de personal y administradores se gestiona en
    backend.
2.  La autorización se aplica en cada caso de uso y endpoint protegido.
3.  Los permisos deben limitarse por tenant y, si corresponde, por
    sucursal.
4.  Un usuario puede tener membresías en uno o más restaurantes solo si
    esa capacidad se aprueba y modela expresamente.
5.  Los roles globales SaaS no deben confundirse con los roles internos
    de un restaurante.
6.  La aplicación no debe confiar en roles o tenant enviados por el
    navegador.
7.  Las acciones sensibles deben quedar auditadas.
8.  Se utilizará ASP.NET Core Identity con su integración EF Core
    estándar, salvo que una necesidad demostrada justifique otra
    implementación.
9.  JWT y refresh tokens deben tener ciclo de vida, rotación, revocación
    y almacenamiento seguro definidos.
10. Los refresh tokens deben generarse con un generador
    criptográficamente seguro y persistirse como hashes, no como
    secretos en texto plano.
11. **Pendiente de decisión:** MFA, recuperación de cuenta, invitaciones
    y política de contraseñas.

## 4.6 Tiempo real

1.  SignalR comunica cambios operativos a clientes autorizados.
2.  La pertenencia a grupos SignalR se determina en servidor.
3.  Un cliente no puede unirse a un grupo de otro restaurante enviando
    un nombre de grupo arbitrario.
4.  Los eventos no reemplazan la persistencia: primero se confirma la
    operación en backend y luego se publica el evento.
5.  Los clientes deben poder recuperar el estado desde la API tras
    reconectarse.
6.  No se debe asumir entrega exactamente una vez; los clientes deben
    tolerar duplicados y reconexiones.
7.  **Pendiente de decisión:** eventos exactos, estrategia de reintentos
    y uso de un outbox transaccional.

## 4.7 Pagos

-   Los pagos quedan fuera del MVP inicial.
-   No se almacenarán datos de tarjetas.
-   Se evaluará una integración con Mercado Pago para Argentina en una
    fase posterior.
-   No se incorpora Stripe al MVP.
-   El estado de pago, cuando exista, deberá validarse mediante
    mecanismos seguros del proveedor y no por una confirmación del
    navegador o de la IA.

------------------------------------------------------------------------

# 5. Stack tecnológico

## 5.1 Backend

  -----------------------------------------------------------------------
  Tecnología              Versión / criterio      Uso
  ----------------------- ----------------------- -----------------------
  .NET SDK                10.0.403 instalado      SDK de desarrollo
                          según verificación      
                          reportada               

  ASP.NET Core            .NET 10                 API y hosting

  C#                      Versión soportada por   Lenguaje
                          .NET 10                 

  Entity Framework Core   10.x                    ORM y migraciones

  Npgsql                  Versión compatible      Proveedor PostgreSQL
                          oficialmente con EF     
                          Core 10                 

  ASP.NET Core Identity   Integración compatible  Identidad de usuarios
                          con .NET 10 / EF Core   
                          10                      

  SignalR                 Integración             Comunicación en tiempo
                          correspondiente a       real
                          ASP.NET Core 10         

  OpenAPI                 Herramientas            Documentación de API
                          compatibles con .NET 10 
  -----------------------------------------------------------------------

No fijar versiones de paquetes por intuición. Antes de crear el proyecto
se debe comprobar la matriz oficial de compatibilidad y fijar versiones
exactas compatibles entre sí.

## 5.2 Frontend

  -----------------------------------------------------------------------
  Tecnología              Criterio                Uso
  ----------------------- ----------------------- -----------------------
  Angular                 21.x                    Aplicaciones web

  TypeScript              Versión exigida por la  Lenguaje
                          versión menor exacta de 
                          Angular                 

  Nx                      22.x compatible con     Monorepo
                          Angular 21              

  RxJS                    Versión compatible con  Flujos asíncronos
                          Angular 21              

  Angular Signals         API nativa de Angular   Estado local/reactivo

  Angular Router          Angular 21              Navegación

  HttpClient              Angular 21              API HTTP

  `@microsoft/signalr`    Cliente compatible con  Tiempo real
                          el servidor ASP.NET     
                          Core 10                 
  -----------------------------------------------------------------------

Se utilizará un único workspace Nx con cuatro aplicaciones y librerías
compartidas. No crear cuatro workspaces separados.

## 5.3 Base de datos

  -----------------------------------------------------------------------
  Tecnología              Criterio                Uso
  ----------------------- ----------------------- -----------------------
  PostgreSQL              18.x                    Persistencia relacional

  Npgsql                  Compatible con EF Core  Acceso desde .NET
                          10                      

  RLS                     Políticas PostgreSQL    Defensa adicional de
                          diseñadas y probadas    aislamiento

  UUID                    Preferir funciones      Identificadores
                          nativas disponibles en  
                          PostgreSQL 18, según el 
                          caso                    

  pgvector                Postergado              Posible búsqueda
                                                  semántica futura
  -----------------------------------------------------------------------

El puerto TCP 5432 activo no demuestra por sí solo que la instancia sea
PostgreSQL 18. La versión debe verificarse consultando la instancia real
antes de cerrar la matriz del entorno.

## 5.4 IA local

  -----------------------------------------------------------------------
  Tecnología              Criterio                Uso
  ----------------------- ----------------------- -----------------------
  Ollama                  Servicio local          Ejecución de modelos

  Qwen 3.5 9B             Modelo actualmente      Asistente
                          instalado               conversacional

  API Ollama              Acceso exclusivo desde  Inferencia
                          backend                 

  Herramientas            Contratos definidos por Consultas y acciones
  controladas             aplicación              acotadas
  -----------------------------------------------------------------------

El backend debe encapsular la integración con Ollama para poder cambiar
modelo o proveedor local sin acoplar los módulos de negocio al protocolo
específico.

## 5.5 Infraestructura inicial

-   Windows como entorno actual de desarrollo.
-   PostgreSQL local.
-   Ollama local.
-   Sin Redis inicialmente.
-   Sin servicios cloud de IA.
-   Sin microservicios en el MVP.
-   Sin Python/FastAPI en la arquitectura inicial.
-   Logging estructurado.
-   Pruebas automatizadas en backend, frontend y base de datos.

**Pendiente:** estrategia de despliegue productivo, sistema operativo
del servidor, contenedores, backups, monitoreo, dominio, TLS y alta
disponibilidad.

------------------------------------------------------------------------

# 6. Arquitectura de solución .NET

## 6.1 Estilo arquitectónico

Se propone un monolito modular con una única API desplegable. Los
módulos comparten proceso y despliegue, pero deben mantener límites de
responsabilidad, contratos y dependencias explícitos.

No es una arquitectura de microservicios. Separar proyectos .NET no
significa que cada proyecto se despliegue como servicio independiente.

## 6.2 Proyectos .NET propuestos

La estructura exacta debe validarse antes de crear archivos. Propuesta:

``` text
backend/
└── src/
    ├── RestIA.Api/
    ├── RestIA.Core/
    ├── RestIA.Application/
    ├── RestIA.Infrastructure/
    ├── RestIA.Contracts/
    └── Modules/
        ├── RestIA.Modules.Identity/
        ├── RestIA.Modules.Tenants/
        ├── RestIA.Modules.Restaurants/
        ├── RestIA.Modules.Menu/
        ├── RestIA.Modules.Orders/
        ├── RestIA.Modules.Tables/
        ├── RestIA.Modules.Kitchen/
        ├── RestIA.Modules.AI/
        ├── RestIA.Modules.Realtime/
        ├── RestIA.Modules.Billing/
        └── RestIA.Modules.Audit/

└── tests/
    ├── RestIA.UnitTests/
    ├── RestIA.IntegrationTests/
    ├── RestIA.ArchitectureTests/
    └── RestIA.SecurityTests/
```

**Nota:** esta estructura es una propuesta lógica. Se debe evitar crear
proyectos por cada entidad o por cada carpeta sin una razón
arquitectónica. También debe evaluarse si algunos módulos pueden
comenzar como carpetas/ensamblados dentro de menos proyectos para
reducir complejidad inicial.

### `RestIA.Api`

Responsabilidad: - Punto de entrada ejecutable. - Configuración del
host. - Registro de dependencias. - Middleware. - Autenticación y
autorización HTTP. - Endpoints y composición de módulos. - OpenAPI. -
Configuración de CORS, límites y encabezados. - Mapeo de hubs SignalR.

No debe contener reglas centrales de negocio ni consultas SQL dispersas.

### `RestIA.Core`

Responsabilidad: - Conceptos centrales del dominio. - Entidades y
objetos de valor. - Enumeraciones de dominio. - Reglas e invariantes que
no dependen de infraestructura. - Excepciones de dominio.

No debe depender de ASP.NET Core, EF Core, Npgsql, Ollama ni Angular.

### `RestIA.Application`

Responsabilidad: - Casos de uso. - Orquestación de operaciones. -
Interfaces/puertos requeridos por los casos de uso. - Validación de
comandos y consultas. - DTO internos de aplicación cuando corresponda. -
Coordinación de transacciones y autorización de aplicación.

No debe contener detalles de transporte HTTP ni depender de
implementaciones concretas de infraestructura.

### `RestIA.Infrastructure`

Responsabilidad: - DbContext y configuraciones EF Core. - Repositorios
cuando aporten valor real. - Implementaciones de persistencia. -
Adaptadores de Identity. - Cliente de Ollama. - Servicios externos y
filesystem cuando se requieran. - Implementaciones de auditoría. -
Publicación de eventos y outbox, si se adopta.

Depende de Application/Core, nunca al revés.

### `RestIA.Contracts`

Responsabilidad: - Contratos de entrada/salida expuestos por API. -
Requests y responses. - Esquemas públicos compartidos cuando sea
necesario.

No debe convertirse en un contenedor de entidades de dominio ni de
lógica de negocio.

### Módulos de negocio

  -----------------------------------------------------------------------
  Módulo                              Responsabilidad principal
  ----------------------------------- -----------------------------------
  Identity                            Usuarios, credenciales, sesiones,
                                      autenticación y refresh tokens.

  Tenants                             Alta, estado y contexto de
                                      restaurantes como clientes SaaS.

  Restaurants                         Datos comerciales, sucursales y
                                      configuración del restaurante.

  Menu                                Categorías, productos, variantes,
                                      ingredientes, alérgenos y
                                      disponibilidad.

  Tables                              Salas, mesas, códigos QR y sesiones
                                      públicas.

  Orders                              Carrito validado, pedidos,
                                      detalles, importes y estados.

  Kitchen                             Cola de preparación, tickets y
                                      estados KDS.

  AI                                  Orquestación conversacional,
                                      contexto, herramientas y adaptador
                                      Ollama.

  Realtime                            Hubs, grupos autorizados y
                                      distribución de eventos.

  Billing                             Planes, suscripciones y pagos
                                      futuros; fuera del MVP inicial.

  Audit                               Registro de acciones relevantes y
                                      trazabilidad.
  -----------------------------------------------------------------------

La ubicación definitiva de cada módulo entre Core, Application e
Infrastructure debe seguir una regla consistente. No crear dependencias
circulares.

## 6.3 Dirección de dependencias

Dirección conceptual recomendada:

``` text
RestIA.Api
   ├── RestIA.Application
   ├── RestIA.Infrastructure
   └── RestIA.Contracts

RestIA.Infrastructure
   ├── RestIA.Application
   └── RestIA.Core

RestIA.Application
   └── RestIA.Core

RestIA.Core
   └── (sin dependencias de infraestructura/framework)
```

Los módulos deben respetar la misma dirección. Las referencias concretas
entre módulos se documentarán y se comprobarán con pruebas
arquitectónicas.

------------------------------------------------------------------------

# 7. Modelo conceptual del negocio

## 7.1 Jerarquía organizativa

``` text
Tenant / Restaurante
└── Sucursal
    └── Sala
        └── Mesa
            └── Sesión QR
                └── Pedido
                    └── Detalle de pedido
```

El menú se asocia al restaurante y, si se decide soportar diferencias
por sucursal, deberá definirse la política de precios y disponibilidad
por sucursal.

## 7.2 Entidades conceptuales principales

  -----------------------------------------------------------------------
  Entidad                             Propósito
  ----------------------------------- -----------------------------------
  Tenant / Restaurant                 Cliente SaaS y propietario lógico
                                      de los datos.

  Branch                              Sucursal física.

  DiningRoom                          Sala o sector dentro de una
                                      sucursal.

  Table                               Mesa física identificada por
                                      código.

  QRSession                           Sesión limitada originada por el
                                      acceso QR.

  User                                Identidad de una persona del
                                      sistema.

  Membership                          Relación de usuario con
                                      restaurante/sucursal y permisos.

  Role / Permission                   Autorizaciones del personal.

  Category                            Categoría del menú.

  Product                             Producto ofrecido.

  ProductVariant                      Variante, tamaño u opción de
                                      producto, si aplica.

  ModifierGroup                       Grupo de adicionales o elecciones.

  ModifierOption                      Opción dentro de un grupo de
                                      modificadores.

  Ingredient                          Ingrediente registrado.

  Allergen                            Alérgeno asociado a
                                      ingredientes/productos.

  Cart                                Carrito temporal del comensal.

  CartItem                            Línea del carrito.

  Order                               Pedido confirmado.

  OrderItem                           Fotografía histórica de cada línea
                                      pedida.

  KitchenTicket                       Representación operativa para
                                      preparación.

  Conversation                        Conversación con el asistente,
                                      sujeta a política de retención.

  AIMessage                           Mensaje y metadatos de interacción.

  AuditEntry                          Acción relevante registrada.

  Plan / Subscription                 Plan y suscripción SaaS futura.
  -----------------------------------------------------------------------

Esta lista es conceptual, no un esquema SQL definitivo. No implica que
todas las entidades deban crearse en la primera migración.

## 7.3 Estados de pedido

Debe definirse una máquina de estados explícita. Como punto de partida
para discutir:

``` text
Received
   ├── Accepted
   │     ├── InPreparation
   │     │      ├── Ready
   │     │      │    └── Delivered
   │     │      └── Cancelled (si la política lo permite)
   │     └── Cancelled (si la política lo permite)
   └── Rejected
```

Los nombres, transiciones, responsables y reglas de cancelación son
**pendientes de aprobación**. No codificar esta propuesta como
definitiva sin acordar el flujo operativo real.

------------------------------------------------------------------------

# 8. Aplicaciones Angular dentro de Nx

## 8.1 Workspace

Un único workspace Nx:

``` text
frontend/
├── apps/
│   ├── customer-chat/
│   ├── restaurant-admin/
│   ├── waiter-app/
│   └── restia-owner/
├── libs/
│   ├── shared-ui/
│   ├── core-models/
│   ├── api-client/
│   ├── auth/
│   ├── tenant-context/
│   ├── realtime/
│   └── feature-*/
├── nx.json
├── package.json
└── tsconfig.base.json
```

Los nombres finales y límites de librerías deben ajustarse para evitar
fragmentación prematura.

## 8.2 `customer-chat`

Aplicación pública para comensales.

Funciones: - Entrada desde QR. - Validación/recuperación de contexto de
restaurante, sucursal y mesa. - Menú y búsqueda. - Chat con IA. -
Carrito. - Confirmación explícita del pedido. - Seguimiento del pedido
cuando esté habilitado.

Consideraciones: - No confiar en IDs recibidos del navegador. - Sesión
pública de alcance reducido. - No almacenar secretos administrativos. -
No permitir que el navegador establezca precios o estados finales. -
Manejar pérdida de conexión y reintentos sin duplicar pedidos.

## 8.3 `restaurant-admin`

Aplicación privada de administración del restaurante.

Funciones: - Login. - Datos del restaurante y sucursales. - Salas y
mesas. - Gestión de menú. - Productos, categorías, variantes y
modificadores. - Disponibilidad. - Usuarios y permisos. - Consultas e
informes operativos. - Configuración del asistente y contenido de
referencia permitido.

## 8.4 `waiter-app`

Aplicación de operación interna.

Funciones: - Vista de mesas. - Pedidos activos. - Detalle de pedido. -
Acciones de atención según rol. - Pantalla KDS. - Actualizaciones en
tiempo real. - Recuperación del estado tras reconexión.

Debe definirse si mozos y cocina compartirán una única aplicación con
vistas/permisos distintos o si se habilitará una interfaz KDS dedicada
dentro de esta app.

## 8.5 `restia-owner`

Aplicación privada de administración global.

Funciones: - Gestión de tenants. - Activación/suspensión. - Consulta del
estado de restaurantes. - Gestión de planes y límites cuando se
implemente billing. - Administración de parámetros globales. - Auditoría
y soporte. - Métricas globales.

El acceso debe estar reservado a roles globales específicos. Un
administrador de restaurante no debe obtener acceso a funciones de
propietario SaaS.

## 8.6 Librerías compartidas

  -----------------------------------------------------------------------
  Librería                            Responsabilidad
  ----------------------------------- -----------------------------------
  `shared-ui`                         Componentes visuales comunes sin
                                      reglas de negocio específicas.

  `core-models`                       Tipos y modelos compartidos del
                                      frontend; no entidades EF ni
                                      modelos internos del backend.

  `api-client`                        Clientes HTTP, contratos generados
                                      o adaptadores de API.

  `auth`                              Estado de autenticación y
                                      utilidades comunes de sesión.

  `tenant-context`                    Contexto de restaurante/sucursal
                                      autorizado por backend.

  `realtime`                          Cliente SignalR y manejo de
                                      reconexión/eventos.

  `feature-*`                         Funcionalidades reutilizables solo
                                      cuando exista una necesidad real
                                      entre aplicaciones.
  -----------------------------------------------------------------------

No compartir componentes por obligación. Cada app puede tener interfaces
específicas si eso reduce acoplamiento.

------------------------------------------------------------------------

# 9. Seguridad y protección de datos

## 9.1 Capas de seguridad

1.  Autenticación de usuarios internos.
2.  Autorización por rol, permiso, tenant y alcance de sucursal.
3.  Sesiones QR públicas con capacidades limitadas.
4.  Validación de entrada y reglas de negocio en servidor.
5.  Restricciones relacionales en PostgreSQL.
6.  RLS como defensa adicional para tablas tenant-scoped.
7.  Protección de secretos y credenciales.
8.  Logging sin contraseñas, tokens, datos de tarjeta ni contenido
    sensible innecesario.
9.  Auditoría de acciones críticas.
10. Pruebas de aislamiento y acceso indebido.

## 9.2 RLS y contexto de tenant

El diseño de RLS debe especificar: - Qué tablas son globales. - Qué
tablas pertenecen a un tenant. - Qué tablas se consultan en contextos QR
anónimos. - Qué rol PostgreSQL utiliza la aplicación. - Cómo se
establece el contexto tenant por transacción. - Cómo se limpia o
restablece el contexto al reutilizar conexiones del pool. - Cómo se
ejecutan migraciones con privilegios separados. - Cómo se prueban
intentos de acceso cross-tenant.

Los GUC de PostgreSQL sirven para transportar contexto de
sesión/transacción a políticas; por sí solos no autentican ni autorizan
a una persona. El backend debe verificar identidad y permisos antes de
establecer el contexto.

No debe suponerse que RLS reemplaza las claves foráneas compuestas ni
las validaciones de aplicación.

## 9.3 Auditoría y logging

Registrar, según criticidad: - Inicio/cierre de sesión y eventos de
seguridad. - Cambios de roles y membresías. - Cambios de menú y
precios. - Creación, rechazo, cancelación y cambios de estado de
pedidos. - Cambios de configuración. - Acciones administrativas
globales. - Fallos de autorización relevantes.

No registrar: - Contraseñas. - JWT completos o refresh tokens. -
Secretos. - Datos de tarjeta. - Información personal innecesaria. -
Prompts o conversaciones completas por defecto sin política de retención
y justificación.

------------------------------------------------------------------------

# 10. Tiempo real con SignalR

SignalR se utilizará para propagar eventos de operación, especialmente
pedidos y KDS.

Posibles eventos iniciales: - `OrderCreated` - `OrderAccepted` -
`OrderRejected` - `OrderStatusChanged` - `KitchenTicketCreated` -
`KitchenTicketUpdated` - `TableStatusChanged`

Los nombres son ilustrativos y deben cerrarse en el contrato de eventos.

Reglas: - La API autoriza la conexión y el acceso a grupos. - Los grupos
se asignan desde el servidor. - El evento se emite después de persistir
el cambio. - Los clientes pueden consultar nuevamente el estado por
HTTP. - Se debe contemplar reconexión, duplicados y eventos fuera de
orden. - Evaluar outbox transaccional para evitar inconsistencias entre
commit y publicación.

------------------------------------------------------------------------

# 11. Pruebas y criterios de calidad

## 11.1 Backend

-   Pruebas unitarias de reglas de dominio.
-   Pruebas de casos de uso.
-   Pruebas de integración con PostgreSQL real o entorno reproducible
    equivalente.
-   Pruebas de endpoints y autorización.
-   Pruebas de migraciones.
-   Pruebas de concurrencia e idempotencia de pedidos.
-   Pruebas de aislamiento cross-tenant.
-   Pruebas de RLS con el rol real de runtime, no solo con superusuario.
-   Pruebas de transacciones y reutilización de conexiones.

## 11.2 Frontend

-   Pruebas unitarias de componentes y servicios.
-   Pruebas de rutas y guards.
-   Pruebas de flujos principales.
-   Pruebas de errores HTTP y expiración de sesión.
-   Pruebas de reconexión SignalR.
-   Pruebas de accesibilidad y diseño adaptable.

## 11.3 IA

-   Consultas sobre productos existentes.
-   Consultas sobre productos inexistentes.
-   Precios y disponibilidad.
-   Alérgenos desconocidos.
-   Intentos de prompt injection.
-   Solicitudes de acceso a otro tenant.
-   Intentos de ejecutar herramientas no permitidas.
-   Intentos de confirmar pedidos o alterar importes.
-   Respuestas sin información suficiente.
-   Límites de latencia, memoria y concurrencia.

La IA se considera aceptable cuando las restricciones se mantienen
incluso si el modelo responde de manera incorrecta o maliciosa.

## 11.4 Criterios generales de aceptación

-   Ningún usuario puede leer o modificar datos de otro tenant.
-   Ningún precio enviado por frontend se acepta como autoridad.
-   Ningún pedido se crea dos veces por reintentos equivalentes.
-   Ninguna acción crítica depende exclusivamente de la IA.
-   Los permisos se verifican en backend.
-   La pérdida de conexión no deja al cliente con un estado
    irrecuperable.
-   Las migraciones pueden aplicarse desde una base limpia y en un orden
    reproducible.
-   Las versiones de dependencias son compatibles y están fijadas.
-   La solución puede compilarse y probarse desde instrucciones
    documentadas.

------------------------------------------------------------------------

# 12. Fuera del MVP y evolución futura

Fuera del MVP inicial: - Procesamiento de pagos. - Mercado Pago. -
Facturación SaaS automatizada. - Redis. - Microservicios. -
Python/FastAPI como servicio de IA. - Búsqueda vectorial con pgvector. -
Integraciones externas de delivery. - Aplicaciones móviles nativas. -
Analítica avanzada y predicción de demanda.

Estas funcionalidades podrán evaluarse cuando exista una necesidad
validada y una base estable.

------------------------------------------------------------------------

# 13. Riesgos y decisiones pendientes

  -----------------------------------------------------------------------
  Tema                    Estado                  Qué falta resolver
  ----------------------- ----------------------- -----------------------
  Versión exacta          Pendiente de            Consultar versión de la
  PostgreSQL              verificación            instancia activa.

  RAM disponible          Pendiente               Medir RAM total/libre y
                                                  evaluar Ollama.

  Versiones EF            Pendiente de cierre     Confirmar matriz
  Core/Npgsql                                     oficial y fijar
                                                  versiones compatibles.

  Nx/Angular/TypeScript   Pendiente de cierre     Alinear versiones según
                          exacto                  matriz de Angular 21 y
                                                  Nx 22.

  Modelo de sucursales    Parcial                 Definir menú, precios y
                                                  disponibilidad globales
                                                  o por sucursal.

  Inventario              Pendiente               Definir si se controla
                                                  stock y a qué nivel.

  Flujo de pedido         Parcial                 Aprobar estados,
                                                  cancelaciones,
                                                  modificaciones y
                                                  división de cuentas.

  Sesiones QR             Pendiente               Token, expiración,
                                                  rotación y alcance de
                                                  sesión.

  RLS                     Pendiente de diseño     Matriz de tablas,
                          detallado               roles, políticas y
                                                  pruebas.

  Usuarios/membresías     Pendiente               Multi-restaurante,
                                                  invitaciones, MFA y
                                                  permisos.

  Retención IA            Pendiente               Almacenamiento,
                                                  anonimización y
                                                  eliminación de
                                                  conversaciones.

  Planes SaaS             Pendiente               Trial, precios, límites
                                                  y cobro.

  Despliegue              Pendiente               Hosting, sistema
                                                  operativo,
                                                  contenedores, backups y
                                                  observabilidad.

  KDS                     Parcial                 Dispositivos,
                                                  impresión, estaciones y
                                                  flujo de cocina.
  -----------------------------------------------------------------------

------------------------------------------------------------------------

# 14. Orden propuesto de trabajo

La Fase 0 debe cerrar decisiones y documentación, no implementar
funcionalidades.

1.  Aprobar visión, actores y alcance.
2.  Aprobar reglas de negocio y flujos de pedidos.
3.  Cerrar arquitectura de proyectos .NET.
4.  Cerrar estructura Nx y límites de las cuatro apps.
5.  Diseñar modelo relacional y restricciones.
6.  Diseñar multi-tenancy, roles y RLS.
7.  Definir contratos de API y eventos.
8.  Definir estrategia de IA y herramientas.
9.  Definir estrategia de pruebas y criterios de aceptación.
10. Preparar plan de implementación por fases.

Cada bloque debe revisarse y aprobarse antes de pasar al siguiente. Una
auditoría o propuesta de Cline no constituye autorización para ejecutar
cambios.

------------------------------------------------------------------------

# 15. Condiciones para iniciar implementación

No iniciar la Fase 1 hasta que: - Las decisiones críticas de
arquitectura estén aprobadas. - El modelo de datos y sus restricciones
estén revisados. - La estrategia multi-tenant/RLS tenga pruebas de
diseño. - La matriz de versiones esté cerrada. - Los límites entre
módulos estén documentados. - Los flujos de pedido estén definidos. - El
alcance del MVP esté aprobado. - Exista un plan de pruebas y aceptación.

**Estado actual:** RestIA se encuentra en planificación y auditoría
arquitectónica de Fase 0. Este documento es una especificación
consolidada para revisión, no evidencia de que el software esté
implementado ni de que el entorno haya sido verificado en su totalidad.
