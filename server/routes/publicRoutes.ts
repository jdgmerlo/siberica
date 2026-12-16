import express from 'express';
import type { BillingCycle, TableRequestType } from '../../src/db/repository.ts';
import { defaultServerContainer } from '../container.ts';
import type { PublicRouterDeps } from '../ports/index.ts';

export function createPublicRouter(
  deps: PublicRouterDeps = defaultServerContainer.publicRouterDeps,
): express.Router {
  const { saas, diner, discovery, delivery, ai, session: sessionPort, realtime, http } = deps;
  const router = express.Router();

  router.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'SIBERICA',
    });
  });

  router.get('/api/public/saas-info', async (_req, res) => {
    try {
      const settings = await saas.getSaasSettings();
      res.json({
        brandName: settings.brandName,
        maintenanceMode: settings.maintenanceMode,
        maintenanceMessage: settings.maintenanceMessage,
        systemVersion: settings.systemVersion || '1.0.0',
        systemVersionNotes: settings.systemVersionNotes || '',
        systemVersionUpdatedAt: settings.systemVersionUpdatedAt,
      });
    } catch {
      res.json({
        brandName: 'SIBERICA',
        maintenanceMode: false,
        maintenanceMessage: '',
        systemVersion: '1.0.0',
        systemVersionNotes: '',
        systemVersionUpdatedAt: new Date().toISOString(),
      });
    }
  });

  // --- COMMERCIAL SAAS SHOWCASE, PUBLIC PLANS, SELF-SERVICE ONBOARDING & LEADS ---
  router.get('/api/public/plans', async (_req, res) => {
    try {
      const plans = await saas.listSaasPlans(true);
      res.json({ plans });
    } catch (err) {
      http.sendRouteError(res, err, 500, 'No se pudieron cargar los planes comerciales.');
    }
  });

  router.post(
    '/api/public/onboarding/start',
    http.rateLimitMiddleware(15, 60_000),
    async (req, res) => {
      try {
        const result = await saas.startPublicOnboarding({
          restaurantName: String(req.body?.restaurantName || ''),
          city: String(req.body?.city || ''),
          branchName: typeof req.body?.branchName === 'string' ? req.body.branchName : undefined,
          branchAddress:
            typeof req.body?.branchAddress === 'string' ? req.body.branchAddress : undefined,
          cuit: typeof req.body?.cuit === 'string' && req.body.cuit.trim() ? req.body.cuit : undefined,
          phone: String(req.body?.phone || ''),
          adminName: typeof req.body?.adminName === 'string' ? req.body.adminName : undefined,
          adminEmail: String(req.body?.adminEmail || ''),
          password: String(req.body?.password ?? req.body?.adminPassword ?? ''),
          planCode: String(req.body?.planCode || 'Pro'),
          billingCycle: (req.body?.billingCycle === 'annual' ? 'annual' : 'monthly') as BillingCycle,
          startMode:
            req.body?.startMode === 'pay_now' || req.body?.startTrial === false
              ? 'pay_now'
              : 'trial',
          paymentGateway: req.body?.paymentGateway,
          cardLast4: typeof req.body?.cardLast4 === 'string' ? req.body.cardLast4 : undefined,
        });
        res.status(201).json(result);
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo iniciar el registro.');
      }
    },
  );

  router.post(
    '/api/public/onboarding/verify',
    http.rateLimitMiddleware(20, 60_000),
    async (req, res) => {
      try {
        const provisioned = await saas.verifyAndProvisionOnboarding({
          verificationId: Number(req.body?.verificationId),
          email: String(req.body?.email || ''),
          code: String(req.body?.code || ''),
        });
        const token = sessionPort.signSessionToken(provisioned.user, 'staff');
        res.setHeader('Cache-Control', 'no-store');
        sessionPort.setSessionCookie(req, res, sessionPort.staffCookieName, token);
        realtime.broadcastToRoom('platform:global', 'tenant:updated', provisioned.tenant);
        res.status(201).json({
          token,
          user: provisioned.user,
          memberships: provisioned.memberships,
          tenant: provisioned.tenant,
          initialTable: provisioned.initialTable,
          initialInvoice: provisioned.initialInvoice,
        });
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo verificar el registro.');
      }
    },
  );

  router.post(
    '/api/public/demo-session',
    http.rateLimitMiddleware(20, 60_000),
    async (req, res) => {
      try {
        const demo = await saas.startOrResumeLiveDemoSession();
        const token = sessionPort.signSessionToken(demo.user, 'staff');
        res.setHeader('Cache-Control', 'no-store');
        sessionPort.setSessionCookie(req, res, sessionPort.staffCookieName, token);
        res.status(200).json({
          token,
          user: demo.user,
          memberships: demo.memberships,
          tenant: demo.tenant,
          demoQrToken: demo.demoQrToken,
        });
      } catch (err) {
        http.sendRouteError(res, err, 500, 'No se pudo iniciar la demo en vivo.');
      }
    },
  );

  router.post('/api/public/leads', http.rateLimitMiddleware(15, 60_000), async (req, res) => {
    try {
      const lead = await saas.createSaasLead({
        restaurantName: String(req.body?.restaurantName || ''),
        contactName: String(req.body?.contactName || ''),
        email: String(req.body?.email || ''),
        phone: typeof req.body?.phone === 'string' ? req.body.phone : '',
        city: typeof req.body?.city === 'string' ? req.body.city : '',
        planInterest: typeof req.body?.planInterest === 'string' ? req.body.planInterest : 'Pro',
        tablesCountEstimate: Number(req.body?.tablesCountEstimate || 15),
        notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
      });
      realtime.broadcastToRoom('platform:global', 'lead:created', lead);
      res.status(201).json({ lead });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo registrar la solicitud.');
    }
  });

  // --- APPLICATION-WIDE ERROR LOGGING & REPORTING ---
  router.post('/api/error-reports', http.rateLimitMiddleware(40, 60_000), async (req, res) => {
    try {
      const token = http.readBearerToken(req);
      const staffSession = token ? sessionPort.verifySessionToken(token, 'staff') : null;
      const ownerSession = token ? sessionPort.verifySessionToken(token, 'owner') : null;
      const qrSessionId =
        typeof req.body?.qrSessionId === 'string' ? req.body.qrSessionId.trim() : '';

      let tenantId: number | null = null;
      let reporterEmail = 'anonymous';

      if (ownerSession && (await saas.isGlobalOwnerActive(ownerSession.email))) {
        reporterEmail = ownerSession.email;
        const rawTid = Number(req.body?.tenantId);
        if (Number.isInteger(rawTid) && rawTid > 0) tenantId = rawTid;
      } else if (staffSession) {
        reporterEmail = staffSession.email;
        const rawTid = Number(req.body?.tenantId);
        if (Number.isInteger(rawTid) && rawTid > 0) {
          const membership = await saas.getUserMembershipForTenant(staffSession.email, rawTid, [
            'waiter',
            'kitchen',
            'restaurant_admin',
          ]);
          if (membership) tenantId = membership.tenantId;
        }
      } else if (qrSessionId) {
        const qr = await diner.getQRSessionById(qrSessionId);
        if (qr) {
          tenantId = qr.tenantId;
          reporterEmail = `Mesa ${qr.tableCode} (QR)`;
        }
      }

      const report = await saas.createErrorReport({
        tenantId,
        sourceApp: typeof req.body?.sourceApp === 'string' ? req.body.sourceApp : 'portal',
        severity: typeof req.body?.severity === 'string' ? req.body.severity : 'error',
        message: String(req.body?.message || ''),
        stackTrace: typeof req.body?.stackTrace === 'string' ? req.body.stackTrace : '',
        urlPath: typeof req.body?.urlPath === 'string' ? req.body.urlPath : '/',
        reporterEmail,
        userNotes: typeof req.body?.userNotes === 'string' ? req.body.userNotes : '',
      });

      realtime.broadcastToRoom('platform:global', 'error_report:created', report);
      res.status(201).json({ report });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo registrar el reporte de error.',
      });
    }
  });

  // --- PUBLIC QR DINER EXPERIENCE ---
  router.post('/api/public/qr-session', http.rateLimitMiddleware(60, 60_000), async (req, res) => {
    try {
      const qrToken = String(req.body?.qrToken || '').trim();
      if (!qrToken) {
        res.status(400).json({ error: 'Falta el código QR de la mesa.' });
        return;
      }
      const data = await diner.openOrResumeQRSession(qrToken);
      if (data?.table?.status === 'browsing' && data?.tenant?.id) {
        realtime.broadcastToRoom(
          `tenant:${data.tenant.id}`,
          'table:status_changed',
          data.table,
        );
        realtime.broadcastToRoom(`tenant:${data.tenant.id}`, 'brain:updated', {
          reason: 'qr_browsing',
          tableId: data.table.id,
        });
      }
      res.json(data);
    } catch (err) {
      http.sendRouteError(res, err, 404, 'QR inválido.');
    }
  });

  router.get('/api/public/orders', http.rateLimitMiddleware(60, 60_000), async (req, res) => {
    try {
      const qrSessionId = String(req.query.qrSessionId || '').trim();
      if (!qrSessionId) {
        res.status(400).json({ error: 'Se requiere qrSessionId.' });
        return;
      }
      const session = await diner.getQRSessionById(qrSessionId);
      if (!session) {
        res.status(401).json({ error: 'Sesión QR inválida o expirada.' });
        return;
      }
      const tableOrders = await diner.getPublicOrdersForSession(session.id);
      res.json({ orders: tableOrders });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error consultando pedidos.',
      });
    }
  });

  router.post('/api/public/orders', http.rateLimitMiddleware(30, 60_000), async (req, res) => {
    try {
      const qrSessionId = String(req.body?.qrSessionId || '').trim();
      const idempotencyKey = String(req.body?.idempotencyKey || '').trim();
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      const items = rawItems.map((it: Record<string, unknown>) => ({
        productId: Number(it.productId),
        quantity: Number(it.quantity),
        variantId: typeof it.variantId === 'string' ? it.variantId : undefined,
        modifierOptionIds: Array.isArray(it.modifierOptionIds)
          ? it.modifierOptionIds.map(String)
          : undefined,
        comboOptionIds: Array.isArray(it.comboOptionIds)
          ? it.comboOptionIds.map(String)
          : undefined,
        notes: typeof it.notes === 'string' ? it.notes : undefined,
      }));
      const customerNotes = String(req.body?.customerNotes || '');
      const promoCode = typeof req.body?.promoCode === 'string' ? req.body.promoCode : undefined;

      const result = await diner.createOrderFromQR(
        qrSessionId,
        idempotencyKey,
        items,
        customerNotes,
        promoCode,
      );
      if (!result.deduplicated) {
        realtime.broadcastToRoom(`tenant:${result.order.tenantId}`, 'order:created', result.order);
        if (result.table) {
          realtime.broadcastToRoom(
            `tenant:${result.order.tenantId}`,
            'table:status_changed',
            result.table,
          );
        }
        realtime.broadcastToRoom(
          `table:${result.order.qrSessionId}`,
          'order:created',
          result.order,
        );
      }
      res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo procesar el pedido.');
    }
  });

  router.post(
    '/api/public/table-request',
    http.rateLimitMiddleware(30, 60_000),
    async (req, res) => {
      try {
        const qrSessionId = String(req.body?.qrSessionId || '').trim();
        const type = String(req.body?.type || '') as TableRequestType;
        const note = String(req.body?.note || '');
        const result = await diner.createTableRequest(qrSessionId, type, note);
        if (!result.deduplicated) {
          realtime.broadcastToRoom(
            `tenant:${result.request.tenantId}`,
            'table_request:created',
            result.request,
          );
          if (result.table) {
            realtime.broadcastToRoom(
              `tenant:${result.request.tenantId}`,
              'table:status_changed',
              result.table,
            );
          }
          realtime.broadcastToRoom(
            `table:${result.request.qrSessionId}`,
            'table_request:created',
            result.request,
          );
        }
        res.status(result.deduplicated ? 200 : 201).json(result);
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo enviar el aviso.');
      }
    },
  );

  router.post('/api/public/ai/chat', http.rateLimitMiddleware(25, 60_000), async (req, res) => {
    try {
      const qrSessionId = String(req.body?.qrSessionId || '').trim();
      const message = String(req.body?.message || '');
      const session = await diner.getQRSessionById(qrSessionId);
      if (!session) {
        res.status(401).json({ error: 'Sesión QR inválida o expirada.' });
        return;
      }
      const aiResult = await ai.runDinerAssistant(session, message);
      res.json(aiResult);
    } catch (err) {
      http.sendRouteError(res, err, 502, 'Error al consultar el asistente IA.');
    }
  });

  // --- QR SELF-CHECKOUT, FEEDBACK & PUBLIC VENUE / DISCOVERY ---
  router.post('/api/public/qr-checkout', http.rateLimitMiddleware(25, 60_000), async (req, res) => {
    try {
      const publicBaseUrl = http.resolveSafePublicBaseUrl(req);
      const result = await diner.createQrPaymentIntent({
        qrSessionId: String(req.body?.qrSessionId || ''),
        mode: (req.body?.mode || 'full') as 'full' | 'split_equal' | 'selected_items',
        splitPeopleCount: req.body?.splitPeopleCount
          ? Number(req.body.splitPeopleCount)
          : req.body?.splitParts
            ? Number(req.body.splitParts)
            : 1,
        itemKeys: Array.isArray(req.body?.itemKeys) ? req.body.itemKeys.map(String) : [],
        tipPesos: req.body?.tipPesos ? Number(req.body.tipPesos) : 0,
        idempotencyKey:
          typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
        publicBaseUrl,
      });
      realtime.broadcastToRoom(`tenant:${result.intent.tenantId}`, 'qr_payment:created', result.intent);
      realtime.broadcastToRoom(`table:${result.intent.qrSessionId}`, 'qr_payment:created', result.intent);
      res.status(201).json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo iniciar el cobro QR.');
    }
  });

  router.post('/api/public/feedback', http.rateLimitMiddleware(20, 60_000), async (req, res) => {
    try {
      const result = await diner.submitGuestFeedback({
        qrSessionId: String(req.body?.qrSessionId || ''),
        rating: Number(req.body?.rating || 0),
        comment: typeof req.body?.comment === 'string' ? req.body.comment : '',
        guestName: typeof req.body?.guestName === 'string' ? req.body.guestName : '',
        guestContact: typeof req.body?.guestContact === 'string' ? req.body.guestContact : '',
      });
      if (result.isNegativeAlert) {
        realtime.broadcastToRoom(
          `tenant:${result.feedback.tenantId}`,
          'feedback:negative_alert',
          result.feedback,
        );
      } else {
        realtime.broadcastToRoom(
          `tenant:${result.feedback.tenantId}`,
          'feedback:created',
          result.feedback,
        );
      }
      res.status(201).json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo enviar la calificación.');
    }
  });

  async function requireAuthenticatedDinerForGo(
    req: express.Request,
    res: express.Response,
  ): Promise<boolean> {
    const dinerCookieName = sessionPort.dinerCookieName || 'siberica_diner_session';
    const bearerToken = http.readBearerToken(req);
    const cookieToken = sessionPort.readCookieValue(req.headers.cookie, dinerCookieName);
    const token = bearerToken || cookieToken;
    if (!token) {
      res.status(401).json({ error: 'Iniciá sesión en SIBERICA Go para continuar.' });
      return false;
    }
    const session = sessionPort.verifySessionToken(token, 'diner');
    const isRevoked =
      session && session.jti && typeof session.iat === 'number' && sessionPort.isSessionTokenRevoked
        ? await sessionPort.isSessionTokenRevoked({
            email: session.email,
            scope: 'diner',
            jti: session.jti,
            iat: session.iat,
          })
        : false;
    if (!session || isRevoked) {
      if (cookieToken) {
        sessionPort.clearSessionCookie(req, res, dinerCookieName);
      }
      res.status(401).json({ error: 'Tu sesión expiró. Iniciá sesión en SIBERICA Go.' });
      return false;
    }
    if (diner.getDinerUserProfileByUid) {
      const activeProfile = await diner.getDinerUserProfileByUid(session.uid);
      if (!activeProfile) {
        if (cookieToken) {
          sessionPort.clearSessionCookie(req, res, dinerCookieName);
        }
        res.status(401).json({ error: 'Tu cuenta de SIBERICA Go ya no se encuentra activa.' });
        return false;
      }
    }
    return true;
  }

  router.get('/api/public/comer', http.rateLimitMiddleware(90, 60_000), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await requireAuthenticatedDinerForGo(req, res))) return;
    try {
      const latRaw = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
      const lngRaw = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
      const radiusRaw = req.query.radiusKm !== undefined ? Number(req.query.radiusKm) : undefined;
      const geoOnly = req.query.geoOnly === '1' || req.query.geoOnly === 'true';
      const onlyOffers = req.query.onlyOffers === '1' || req.query.onlyOffers === 'true';
      const onlyAvailableTables =
        req.query.onlyAvailableTables === '1' || req.query.onlyAvailableTables === 'true';
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const cuisine = typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined;

      const venues = await discovery.listPublicDiscoveryVenues({
        lat: Number.isFinite(latRaw) ? latRaw : undefined,
        lng: Number.isFinite(lngRaw) ? lngRaw : undefined,
        radiusKm: Number.isFinite(radiusRaw) ? radiusRaw : undefined,
        geoOnly,
        onlyOffers,
        onlyAvailableTables,
        q,
        cuisine,
      });

      res.json({
        venues,
        totalCount: venues.length,
      });
    } catch (err) {
      http.sendRouteError(res, err, 500, 'No se pudo cargar los restaurantes abiertos.');
    }
  });

  router.get('/api/public/comer/:slug', http.rateLimitMiddleware(90, 60_000), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await requireAuthenticatedDinerForGo(req, res))) return;
    try {
      const branchIdRaw =
        req.query.branchId !== undefined ? Number(req.query.branchId) : undefined;
      const detail = await discovery.getPublicDiscoveryVenueDetail(
        String(req.params.slug || ''),
        Number.isInteger(branchIdRaw) && branchIdRaw! > 0 ? branchIdRaw : undefined,
      );
      res.json(detail);
    } catch (err) {
      http.sendRouteError(res, err, 404, 'Restaurante no encontrado.');
    }
  });

  router.get('/api/public/venue/:slug', http.rateLimitMiddleware(90, 60_000), async (req, res) => {
    try {
      const venue = await discovery.getPublicVenueBySlug(String(req.params.slug || ''));
      res.json(venue);
    } catch (err) {
      http.sendRouteError(res, err, 404, 'Restaurante no encontrado.');
    }
  });

  router.post(
    '/api/public/venue/:slug/reservations',
    http.rateLimitMiddleware(20, 60_000),
    async (req, res) => {
      try {
        const result = await discovery.createPublicReservation(String(req.params.slug || ''), {
          branchId: req.body?.branchId ? Number(req.body.branchId) : undefined,
          customerName: String(req.body?.customerName || ''),
          customerPhone: String(req.body?.customerPhone || ''),
          partySize: Number(req.body?.partySize || 2),
          reservedFor: String(req.body?.reservedFor || ''),
          notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
        });
        realtime.broadcastToRoom(
          `tenant:${result.reservation.tenantId}`,
          'reservation:updated',
          result.reservation,
        );
        if (result.table) {
          realtime.broadcastToRoom(
            `tenant:${result.reservation.tenantId}`,
            'table:status_changed',
            result.table,
          );
        }
        res.status(201).json(result);
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo confirmar la reserva.');
      }
    },
  );

  // --- TIENDA ONLINE DELIVERY/RETIRO (/pedir/:slug) ---
  router.get('/api/public/store/:slug', http.rateLimitMiddleware(90, 60_000), async (req, res) => {
    try {
      const store = await delivery.getPublicStorefrontBySlug(String(req.params.slug || ''));
      res.json(store);
    } catch (err) {
      http.sendRouteError(res, err, 404, 'Tienda online no disponible.');
    }
  });

  router.post(
    '/api/public/store/:slug/orders',
    http.rateLimitMiddleware(25, 60_000),
    async (req, res) => {
      try {
        const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
        const items = rawItems.map((it: Record<string, unknown>) => ({
          productId: Number(it.productId),
          quantity: Number(it.quantity),
          variantId: typeof it.variantId === 'string' ? it.variantId : undefined,
          modifierOptionIds: Array.isArray(it.modifierOptionIds)
            ? it.modifierOptionIds.map(String)
            : undefined,
          comboOptionIds: Array.isArray(it.comboOptionIds)
            ? it.comboOptionIds.map(String)
            : undefined,
          notes: typeof it.notes === 'string' ? it.notes : undefined,
        }));
        const result = await delivery.createPublicDeliveryOrder(String(req.params.slug || ''), {
          mode: req.body?.mode === 'pickup' ? 'pickup' : 'delivery',
          branchId: req.body?.branchId ? Number(req.body.branchId) : undefined,
          customerName: String(req.body?.customerName || ''),
          customerPhone: String(req.body?.customerPhone || ''),
          customerEmail: typeof req.body?.customerEmail === 'string' ? req.body.customerEmail : '',
          address: typeof req.body?.address === 'string' ? req.body.address : '',
          zoneId: typeof req.body?.zoneId === 'string' ? req.body.zoneId : undefined,
          promoCode: typeof req.body?.promoCode === 'string' ? req.body.promoCode : undefined,
          items,
          notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
          idempotencyKey:
            typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
          paymentMethod: req.body?.paymentMethod,
        });
        if (!result.deduplicated) {
          realtime.broadcastToRoom(`tenant:${result.order.tenantId}`, 'order:created', result.order);
        }
        res.status(result.deduplicated ? 200 : 201).json(result);
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo enviar tu pedido online.');
      }
    },
  );

  router.get(
    '/api/public/store/track/:trackingCode',
    http.rateLimitMiddleware(60, 60_000),
    async (req, res) => {
      try {
        const status = await delivery.getPublicDeliveryOrderStatus(
          String(req.params.trackingCode || ''),
        );
        res.json(status);
      } catch (err) {
        http.sendRouteError(res, err, 404, 'Pedido no encontrado.');
      }
    },
  );

  return router;
}
