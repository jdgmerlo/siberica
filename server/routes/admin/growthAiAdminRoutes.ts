import type express from 'express';
import type { FlashOfferDiscountType, PromotionType } from '../../../src/types.ts';
import type { AdminRouterDeps } from '../../ports/index.ts';

export function registerGrowthAndAiAdminRoutes(
  router: express.Router,
  deps: AdminRouterDeps,
): void {
  const { menu, settings, stock, deliveryCrm, ai, realtime, http } = deps;

  // --- AI MENU IMPORTER ---
  router.post(
    '/api/admin/ai/import-menu',
    http.rateLimitMiddleware(15, 60_000),
    async (req, res) => {
      try {
        const actor = await http.requireStaffActor(req, ['restaurant_admin']);
        const result = await ai.importMenuFromUpload(actor.tenantId, {
          kind: (req.body?.kind || 'csv_text') as 'image' | 'pdf' | 'csv_text',
          mimeType: typeof req.body?.mimeType === 'string' ? req.body.mimeType : undefined,
          base64Data: typeof req.body?.base64Data === 'string' ? req.body.base64Data : undefined,
          rawText: typeof req.body?.rawText === 'string' ? req.body.rawText : undefined,
        });
        res.json(result);
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo digitalizar la carta con IA.');
      }
    },
  );

  router.post('/api/admin/ai/import-menu/commit', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const categories = Array.isArray(req.body?.categories) ? req.body.categories : [];
      const result = await menu.commitImportedMenu(actor, categories);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', result);
      res.status(201).json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo guardar la carta importada.');
    }
  });

  // --- DELIVERY, CRM, PROMOTIONS, LOYALTY, MESSAGING & SUPPLIERS ---
  router.put('/api/admin/delivery-settings', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const tenant = await deliveryCrm.updateTenantDeliverySettings(actor, req.body || {});
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'tenant:updated', tenant);
      res.json({ tenant });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo guardar la configuración de delivery y canales.');
    }
  });

  router.get('/api/admin/crm-delivery', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const data = await deliveryCrm.getCrmAndDeliveryWorkspace(actor.tenantId);
      res.json(data);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error cargando Tienda Online y Promociones.');
    }
  });

  router.post('/api/admin/promotions', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const promotion = await deliveryCrm.createPromotion(actor, {
        name: String(req.body?.name || ''),
        code: typeof req.body?.code === 'string' ? req.body.code : '',
        type: (req.body?.type || 'percent_discount') as PromotionType,
        value: Number(req.body?.value || 0),
        minOrderPesos: Number(req.body?.minOrderPesos || 0),
        daysOfWeek: Array.isArray(req.body?.daysOfWeek ?? req.body?.daysOfWeekJson)
          ? (req.body?.daysOfWeek ?? req.body?.daysOfWeekJson).map(Number)
          : undefined,
        startHour: req.body?.startHour !== undefined ? Number(req.body.startHour) : undefined,
        endHour: req.body?.endHour !== undefined ? Number(req.body.endHour) : undefined,
        channel:
          req.body?.channel === 'dine_in' || req.body?.channel === 'delivery'
            ? req.body.channel
            : 'all',
      });
      res.status(201).json({ promotion });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo crear la promoción.');
    }
  });

  router.patch('/api/admin/promotions/:promotionId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const promotionId = Number(req.params.promotionId);
      if (!Number.isInteger(promotionId) || promotionId <= 0) {
        res.status(400).json({ error: 'ID de promoción inválido.' });
        return;
      }
      const promotion = await deliveryCrm.togglePromotionStatus(
        actor,
        promotionId,
        Boolean(req.body?.isActive),
      );
      res.json({ promotion });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar la promoción.');
    }
  });

  router.delete('/api/admin/promotions/:promotionId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const promotionId = Number(req.params.promotionId);
      if (!Number.isInteger(promotionId) || promotionId <= 0) {
        res.status(400).json({ error: 'ID de promoción inválido.' });
        return;
      }
      const deleted = await deliveryCrm.deletePromotion(actor, promotionId);
      res.json(deleted);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo eliminar la promoción.');
    }
  });

  // --- FLASH OFFERS (RELÁMPAGO & ANTI-MERMA) ---
  router.get('/api/admin/flash-offers', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const data = await deliveryCrm.getAdminFlashOffersWorkspace(actor.tenantId);
      res.json(data);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error cargando Ofertas Flash.');
    }
  });

  router.post('/api/admin/flash-offers', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const flashOffer = await deliveryCrm.createFlashOffer(actor, {
        title: String(req.body?.title || ''),
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        branchId:
          req.body?.branchId !== undefined && req.body?.branchId !== null && req.body?.branchId !== ''
            ? Number(req.body.branchId)
            : null,
        productId:
          req.body?.productId !== undefined &&
          req.body?.productId !== null &&
          req.body?.productId !== ''
            ? Number(req.body.productId)
            : null,
        discountType: (req.body?.discountType || 'percent') as FlashOfferDiscountType,
        discountPercent:
          req.body?.discountPercent !== undefined ? Number(req.body.discountPercent) : undefined,
        flashPricePesos:
          req.body?.flashPricePesos !== undefined ? Number(req.body.flashPricePesos) : undefined,
        totalUnits:
          req.body?.totalUnits !== undefined &&
          req.body?.totalUnits !== null &&
          req.body?.totalUnits !== ''
            ? Number(req.body.totalUnits)
            : null,
        durationMinutes:
          req.body?.durationMinutes !== undefined ? Number(req.body.durationMinutes) : 120,
        channel:
          req.body?.channel === 'dine_in' || req.body?.channel === 'delivery'
            ? req.body.channel
            : 'all',
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'flash_offers:updated', {
        flashOfferId: flashOffer.id,
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', {
        flashOfferId: flashOffer.id,
      });
      res.status(201).json({ flashOffer });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo lanzar la Oferta Flash.');
    }
  });

  router.patch('/api/admin/flash-offers/:offerId/stop', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const offerId = Number(req.params.offerId);
      if (!Number.isInteger(offerId) || offerId <= 0) {
        res.status(400).json({ error: 'ID de Oferta Flash inválido.' });
        return;
      }
      const flashOffer = await deliveryCrm.stopFlashOffer(actor, offerId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'flash_offers:updated', {
        flashOfferId: flashOffer.id,
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', {
        flashOfferId: flashOffer.id,
      });
      res.json({ flashOffer });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo detener la Oferta Flash.');
    }
  });

  router.delete('/api/admin/flash-offers/:offerId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const offerId = Number(req.params.offerId);
      if (!Number.isInteger(offerId) || offerId <= 0) {
        res.status(400).json({ error: 'ID de Oferta Flash inválido.' });
        return;
      }
      const deleted = await deliveryCrm.deleteFlashOffer(actor, offerId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'flash_offers:updated', { offerId });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', { offerId });
      res.json(deleted);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo eliminar la Oferta Flash.');
    }
  });

  router.get('/api/admin/messaging/logs', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const deliveries = await deliveryCrm.listMessageDeliveries(actor.tenantId);
      res.json({ deliveries });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error cargando historial de mensajería.');
    }
  });

  router.post('/api/admin/messaging/test', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const result = await deliveryCrm.sendTestMessaging(actor, {
        channel: 'email',
        recipient: String(req.body?.recipient || ''),
        message: typeof req.body?.message === 'string' ? req.body.message : undefined,
      });
      res.json({ result });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error enviando mensaje de prueba.');
    }
  });

  // --- ADMIN REAL-TIME ANALYTICS & AI ADVISOR ---
  router.get('/api/admin/ai/analytics', async (req, res) => {
    let actor;
    try {
      actor = await http.requireStaffActor(req, ['restaurant_admin']);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      await settings.getTenantEntitlements(actor.tenantId);
      const stats = await stock.getAdminAnalyticsSnapshot(actor.tenantId);
      res.json({ stats });
    } catch (err) {
      http.sendRouteError(res, err, 500, 'Error calculando métricas en tiempo real.');
    }
  });

  router.post('/api/admin/ai/insights', async (req, res) => {
    let actor;
    try {
      actor = await http.requireStaffActor(req, ['restaurant_admin']);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const result = await ai.generateAdminInsights(actor.tenantId);
      res.json(result);
    } catch (err) {
      http.sendRouteError(res, err, 502, 'No se pudo generar el diagnóstico IA.');
    }
  });

  router.post('/api/admin/ai/chat', async (req, res) => {
    let actor;
    try {
      actor = await http.requireStaffActor(req, ['restaurant_admin']);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const message = String(req.body?.message || '');
      const history = Array.isArray(req.body?.history)
        ? req.body.history.map((h: Record<string, unknown>) => ({
            role: h?.role === 'assistant' ? ('assistant' as const) : ('user' as const),
            text: typeof h?.text === 'string' ? h.text : '',
          }))
        : [];
      const result = await ai.runAdminCopilotChat(actor.tenantId, message, history);
      res.json(result);
    } catch (err) {
      http.sendRouteError(res, err, 502, 'No se pudo consultar al copiloto IA.');
    }
  });

}
