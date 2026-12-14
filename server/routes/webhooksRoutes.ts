import express from 'express';
import { defaultServerContainer } from '../container.ts';
import type { WebhooksRouterDeps } from '../ports/index.ts';

export function createWebhooksRouter(
  deps: WebhooksRouterDeps = defaultServerContainer.webhooksRouterDeps,
): express.Router {
  const { webhooksRepo, rls, realtime, http } = deps;
  const router = express.Router();

  router.post(
    '/api/webhooks/mercadopago/:tenantId',
    http.rateLimitMiddleware(120, 60_000),
    async (req, res) => {
      try {
        const tenantId = Number(req.params.tenantId);
        if (!Number.isInteger(tenantId) || tenantId <= 0) {
          res.status(400).json({ error: 'tenantId inválido.' });
          return;
        }
        const queryDataId =
          typeof req.query['data.id'] === 'string'
            ? req.query['data.id']
            : typeof req.body?.data?.id === 'string' || typeof req.body?.data?.id === 'number'
              ? String(req.body.data.id)
              : '';
        const result = await rls.runWithTenantRls(tenantId, () =>
          webhooksRepo.processMercadoPagoWebhook({
            tenantId,
            body: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
              string,
              unknown
            >,
            queryDataId: queryDataId || undefined,
            xSignature:
              typeof req.headers['x-signature'] === 'string'
                ? req.headers['x-signature']
                : undefined,
            xRequestId:
              typeof req.headers['x-request-id'] === 'string'
                ? req.headers['x-request-id']
                : undefined,
          }),
        );
        const reconciledIntent = result.reconciled?.intent || null;
        if (reconciledIntent) {
          if (reconciledIntent.status === 'approved') {
            realtime.broadcastToRoom(`tenant:${tenantId}`, 'qr_payment:approved', reconciledIntent);
            realtime.broadcastToRoom(
              `table:${reconciledIntent.qrSessionId}`,
              'qr_payment:approved',
              reconciledIntent,
            );
            realtime.broadcastToRoom(`tenant:${tenantId}`, 'cash:updated', {
              intentId: reconciledIntent.id,
            });
          } else {
            realtime.broadcastToRoom(`tenant:${tenantId}`, 'qr_payment:updated', reconciledIntent);
            realtime.broadcastToRoom(
              `table:${reconciledIntent.qrSessionId}`,
              'qr_payment:updated',
              reconciledIntent,
            );
          }
        }
        res.json(result);
      } catch (err) {
        http.sendRouteError(
          res,
          err,
          400,
          'Error procesando notificación automática de Mercado Pago.',
        );
      }
    },
  );

  router.post(
    '/api/webhooks/aggregators/:tenantId/:provider',
    http.rateLimitMiddleware(30, 60_000),
    (_req, res) => {
      res.status(410).json({ error: 'Integración PedidosYa / Rappi descontinuada.' });
    },
  );

  router.post(
    '/api/webhooks/saas/mercadopago',
    http.rateLimitMiddleware(120, 60_000),
    async (req, res) => {
      try {
        const queryDataId =
          typeof req.query['data.id'] === 'string'
            ? req.query['data.id']
            : typeof req.body?.data?.id === 'string' || typeof req.body?.data?.id === 'number'
              ? String(req.body.data.id)
              : '';
        const result = await rls.runWithGlobalRls(() =>
          webhooksRepo.processSaasMpWebhook({
            body: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
              string,
              unknown
            >,
            queryDataId: queryDataId || undefined,
            xSignature:
              typeof req.headers['x-signature'] === 'string'
                ? req.headers['x-signature']
                : undefined,
            xRequestId:
              typeof req.headers['x-request-id'] === 'string'
                ? req.headers['x-request-id']
                : undefined,
          }),
        );
        if (result.tenantId) {
          realtime.broadcastToRoom(`tenant:${result.tenantId}`, 'tenant:subscription_updated', result);
          realtime.broadcastToRoom('platform:global', 'tenant:updated', { id: result.tenantId });
        }
        res.json(result);
      } catch (err) {
        http.sendRouteError(
          res,
          err,
          400,
          'Error procesando notificación de pago de suscripción.',
        );
      }
    },
  );

  return router;
}
