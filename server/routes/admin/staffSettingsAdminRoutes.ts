import type express from 'express';
import type { BillingCycle, StaffRole } from '../../../src/db/repository.ts';
import type { AdminRouterDeps } from '../../ports/index.ts';

export function registerStaffAndSettingsAdminRoutes(
  router: express.Router,
  deps: AdminRouterDeps,
): void {
  const { staff, settings, cash, realtime, http } = deps;

  // --- STAFF MANAGEMENT ---
  router.post('/api/admin/staff', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const membership = await staff.createOrUpdateTenantUserPassword(actor, {
        tenantId: actor.tenantId,
        email: String(req.body?.email || ''),
        displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
        password: String(req.body?.password || ''),
        role: String(req.body?.role || '') as StaffRole,
        pin: typeof req.body?.pin === 'string' ? req.body.pin : undefined,
        permissions:
          req.body?.permissions && typeof req.body.permissions === 'object'
            ? req.body.permissions
            : undefined,
      });
      res.status(201).json({ membership });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error guardando integrante.');
    }
  });

  router.put('/api/admin/staff/:membershipId/pin', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const membershipId = Number(req.params.membershipId);
      if (!Number.isInteger(membershipId) || membershipId <= 0) {
        res.status(400).json({ error: 'ID de integrante inválido.' });
        return;
      }
      const pin = req.body?.pin === null || req.body?.pin === '' ? null : String(req.body?.pin || '');
      const membership = await staff.setStaffMemberPin(actor, membershipId, pin);
      res.json({ membership });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error guardando PIN de operador.');
    }
  });

  router.put('/api/admin/staff/:membershipId/permissions', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const membershipId = Number(req.params.membershipId);
      if (!Number.isInteger(membershipId) || membershipId <= 0) {
        res.status(400).json({ error: 'ID de integrante inválido.' });
        return;
      }
      const membership = await staff.updateStaffMemberPermissions(
        actor,
        membershipId,
        (req.body?.permissions && typeof req.body.permissions === 'object'
          ? req.body.permissions
          : {}) as Record<string, unknown>,
      );
      res.json({ membership });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error actualizando permisos antifraude.');
    }
  });

  router.patch('/api/admin/staff/:membershipId/status', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const membershipId = Number(req.params.membershipId);
      if (!Number.isInteger(membershipId) || membershipId <= 0) {
        res.status(400).json({ error: 'ID de integrante inválido.' });
        return;
      }
      const membership = await staff.setMembershipStatus(
        actor,
        membershipId,
        Boolean(req.body?.isActive),
      );
      res.json({ membership });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error actualizando integrante.');
    }
  });

  router.delete('/api/admin/staff/:membershipId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const membershipId = Number(req.params.membershipId);
      if (!Number.isInteger(membershipId) || membershipId <= 0) {
        res.status(400).json({ error: 'ID de integrante inválido.' });
        return;
      }
      const deleted = await staff.deleteMembership(actor, membershipId);
      res.json(deleted);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error eliminando integrante.');
    }
  });

  router.post('/api/admin/staff/:membershipId/reset-code', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const membershipId = Number(req.params.membershipId);
      if (!Number.isInteger(membershipId) || membershipId <= 0) {
        res.status(400).json({ error: 'ID de integrante inválido.' });
        return;
      }
      const result = await staff.createStaffPasswordResetCode(actor, actor.tenantId, membershipId);
      res.status(201).json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error generando código de recuperación.');
    }
  });

  // --- TENANT SETTINGS, ONBOARDING & SUBSCRIPTION ---
  router.put('/api/admin/printer-settings', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const tenant = await settings.updateTenantPrinterSettings(actor, req.body || {});
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'tenant:printer_updated', tenant);
      res.json({ tenant });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error guardando impresoras.');
    }
  });

  router.patch('/api/admin/orders/:orderId/mark-paid-basic', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const orderId = Number(req.params.orderId);
      if (!Number.isInteger(orderId) || orderId <= 0) {
        res.status(400).json({ error: 'ID de pedido inválido.' });
        return;
      }
      const paymentStatus = req.body?.paymentStatus === 'unpaid' ? 'unpaid' : 'paid';
      const order = await cash.markOrderPaidBasic(actor, orderId, paymentStatus);
      realtime.broadcastToRoom(`tenant:${order.tenantId}`, 'order:status_changed', order);
      realtime.broadcastToRoom(`table:${order.qrSessionId}`, 'order:status_changed', order);
      res.json({ order });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar el estado de cobro.');
    }
  });

  router.post('/api/admin/onboarding/progress', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const tenant = await settings.updateTenantOnboardingProgress(actor, {
        step: req.body?.step !== undefined ? Number(req.body.step) : undefined,
        completed: typeof req.body?.completed === 'boolean' ? req.body.completed : undefined,
      });
      const entitlements = await settings.getTenantEntitlements(actor.tenantId);
      res.json({ tenant, entitlements });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error actualizando el onboarding.');
    }
  });

  router.get('/api/admin/subscription', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const details = await settings.getTenantSubscriptionDetails(actor.tenantId);
      res.json(details);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error consultando la suscripción.');
    }
  });

  router.post(
    '/api/admin/subscription/checkout',
    http.rateLimitMiddleware(20, 60_000),
    async (req, res) => {
      try {
        const actor = await http.requireStaffActor(req, ['restaurant_admin']);
        const appOriginUrl = http.resolveSafePublicBaseUrl(req);
        const result = await settings.checkoutTenantSubscription(actor, {
          planCode: String(req.body?.planCode || 'Pro'),
          billingCycle: (req.body?.billingCycle === 'annual' ? 'annual' : 'monthly') as BillingCycle,
          paymentGateway: req.body?.paymentGateway || 'card_recurring',
          cardLast4: typeof req.body?.cardLast4 === 'string' ? req.body.cardLast4 : undefined,
          billingEmail:
            typeof req.body?.billingEmail === 'string' ? req.body.billingEmail : undefined,
          autoRenew: typeof req.body?.autoRenew === 'boolean' ? req.body.autoRenew : true,
          notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
          appOriginUrl,
        });
        if (result.pendingApproval && result.planChangeRequest) {
          realtime.broadcastToRoom(
            'platform:global',
            'plan_change_request:created',
            result.planChangeRequest,
          );
          realtime.broadcastToRoom(
            `tenant:${actor.tenantId}`,
            'plan_change_request:created',
            result.planChangeRequest,
          );
        } else {
          realtime.broadcastToRoom('platform:global', 'tenant:updated', result.tenant);
          realtime.broadcastToRoom(
            `tenant:${actor.tenantId}`,
            'tenant:subscription_updated',
            result.entitlements,
          );
        }
        res.status(201).json(result);
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo procesar la solicitud de plan.');
      }
    },
  );

  router.post('/api/admin/subscription/cancel-plan-request', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const requestId = Number(req.body?.requestId);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        res.status(400).json({ error: 'ID de solicitud inválido.' });
        return;
      }
      const cancelled = await settings.cancelTenantPlanChangeRequest(actor, requestId);
      realtime.broadcastToRoom('platform:global', 'plan_change_request:updated', cancelled);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'plan_change_request:updated', cancelled);
      res.json({ request: cancelled });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo cancelar la solicitud.');
    }
  });

  router.post('/api/admin/subscription/cancel-auto-renew', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const entitlements = await settings.cancelTenantAutoRenew(actor, Boolean(req.body?.autoRenew));
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'tenant:subscription_updated', entitlements);
      res.json({ entitlements });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar la renovación automática.');
    }
  });

  // --- PAYMENT & REPUTATION SETTINGS ---
  router.put('/api/admin/payment-settings', async (req, res) => {
    let actor;
    try {
      actor = await http.requireStaffActor(req, ['restaurant_admin']);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const result = await settings.updateTenantPaymentSettings(actor, {
        mercadoPagoEnabled: Boolean(req.body?.mercadoPagoEnabled),
        mercadoPagoAccount:
          typeof req.body?.mercadoPagoAccount === 'string' ? req.body.mercadoPagoAccount : '',
        mercadoPagoLink:
          typeof req.body?.mercadoPagoLink === 'string' ? req.body.mercadoPagoLink : '',
        mercadoPagoAccessToken:
          typeof req.body?.mercadoPagoAccessToken === 'string'
            ? req.body.mercadoPagoAccessToken
            : undefined,
        mercadoPagoWebhookSecret:
          typeof req.body?.mercadoPagoWebhookSecret === 'string'
            ? req.body.mercadoPagoWebhookSecret
            : undefined,
        clearMercadoPagoApiCredentials: Boolean(req.body?.clearMercadoPagoApiCredentials),
        transferAlias:
          typeof req.body?.transferAlias === 'string' ? req.body.transferAlias : '',
        transferCbu: typeof req.body?.transferCbu === 'string' ? req.body.transferCbu : '',
        transferBankName:
          typeof req.body?.transferBankName === 'string' ? req.body.transferBankName : '',
      });

      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'tenant:payment_updated', result.tenant);
      for (const sid of result.activeQrSessionIds) {
        realtime.broadcastToRoom(`table:${sid}`, 'tenant:payment_updated', result.tenant);
      }
      res.json({ tenant: result.tenant });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudieron guardar los medios de pago.');
    }
  });

  router.put('/api/admin/reputation-settings', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const tenant = await settings.updateTenantReputationSettings(actor, {
        googleMapsReviewUrl:
          typeof req.body?.googleMapsReviewUrl === 'string' ? req.body.googleMapsReviewUrl : undefined,
        feedbackPromptEnabled:
          typeof req.body?.feedbackPromptEnabled === 'boolean'
            ? req.body.feedbackPromptEnabled
            : undefined,
        publicBookingEnabled:
          typeof req.body?.publicBookingEnabled === 'boolean'
            ? req.body.publicBookingEnabled
            : undefined,
        avgTurnMinutes:
          req.body?.avgTurnMinutes !== undefined ? Number(req.body.avgTurnMinutes) : undefined,
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'tenant:updated', tenant);
      res.json({ tenant });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo guardar la configuración de reservas y reseñas.');
    }
  });
}
