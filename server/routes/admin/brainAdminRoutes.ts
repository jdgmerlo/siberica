import type express from 'express';
import type { AdminRouterDeps } from '../../ports/index.ts';

function broadcastBrainAffectedArea(
  realtime: AdminRouterDeps['realtime'],
  tenantId: number,
  affectedArea: string,
) {
  if (affectedArea === 'tables') {
    realtime.broadcastToRoom(`tenant:${tenantId}`, 'table:status_changed', {
      reason: 'siberica_brain',
    });
  } else if (affectedArea === 'tenant') {
    realtime.broadcastToRoom(`tenant:${tenantId}`, 'tenant:updated', {
      reason: 'siberica_brain_kds',
    });
    realtime.broadcastToRoom(`tenant:${tenantId}`, 'menu:updated', {
      reason: 'siberica_brain_kds',
    });
  } else if (affectedArea === 'menu') {
    realtime.broadcastToRoom(`tenant:${tenantId}`, 'menu:updated', {
      reason: 'siberica_brain_margin',
    });
  } else if (affectedArea === 'flash_offers') {
    realtime.broadcastToRoom(`tenant:${tenantId}`, 'flash_offers:updated', {
      reason: 'siberica_brain_flash',
    });
    realtime.broadcastToRoom(`tenant:${tenantId}`, 'menu:updated', {
      reason: 'siberica_brain_flash',
    });
  }
}

export function registerBrainAdminRoutes(
  router: express.Router,
  deps: AdminRouterDeps,
): void {
  const { brain, realtime, http } = deps;

  router.get('/api/admin/brain', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const workspace = await brain.getBrainWorkspace(actor.tenantId);
      res.json(workspace);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo cargar SIBERICA Brain.');
    }
  });

  router.put('/api/admin/brain/config', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const config = await brain.updateBrainConfig(actor, req.body || {});
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'brain:updated', config);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'tenant:updated', {
        reason: 'siberica_brain_config',
      });
      res.json({ config });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo guardar la configuración de SIBERICA Brain.');
    }
  });

  router.post(
    '/api/admin/brain/evaluate',
    http.rateLimitMiddleware(30, 60_000),
    async (req, res) => {
      try {
        const actor = await http.requireStaffActor(req, ['restaurant_admin']);
        const summary = await brain.runBrainSweepForTenant(actor.tenantId, {
          forceIfDisabled: true,
          requireEnterpriseFeature: true,
        });
        if (summary.changedTables > 0) {
          realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', {
            reason: 'siberica_brain_sweep',
          });
        }
        if (summary.kdsChanged) {
          realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'tenant:updated', {
            reason: 'siberica_brain_kds',
          });
          realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', {
            reason: 'siberica_brain_kds',
          });
        }
        if (summary.marginsAdjusted > 0) {
          realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', {
            reason: 'siberica_brain_margin',
          });
        }
        if (summary.flashLaunched > 0) {
          realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'flash_offers:updated', {
            reason: 'siberica_brain_flash',
          });
          realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', {
            reason: 'siberica_brain_flash',
          });
        }
        realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'brain:updated', summary);
        const workspace = await brain.getBrainWorkspace(actor.tenantId);
        res.json({ summary, workspace });
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo ejecutar el análisis de SIBERICA Brain.');
      }
    },
  );

  router.patch('/api/admin/brain/products/:productId/cost', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const productId = Number(req.params.productId);
      if (!Number.isInteger(productId) || productId <= 0) {
        res.status(400).json({ error: 'ID de plato inválido.' });
        return;
      }
      const product = await brain.updateProductDirectCost(
        actor,
        productId,
        Number(req.body?.costPesos),
      );
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', product);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'brain:updated', {
        reason: 'product_cost_updated',
        productId,
      });
      res.json({ product });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar el costo del plato.');
    }
  });

  router.post('/api/admin/brain/decisions/:decisionId/revert', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const decisionId = Number(req.params.decisionId);
      if (!Number.isInteger(decisionId) || decisionId <= 0) {
        res.status(400).json({ error: 'ID de decisión inválido.' });
        return;
      }
      const result = await brain.revertBrainDecision(actor, decisionId);
      broadcastBrainAffectedArea(realtime, actor.tenantId, result.affectedArea);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'brain:updated', result.decision);
      res.json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo deshacer la decisión.');
    }
  });

  router.post('/api/admin/brain/decisions/:decisionId/approve', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const decisionId = Number(req.params.decisionId);
      if (!Number.isInteger(decisionId) || decisionId <= 0) {
        res.status(400).json({ error: 'ID de propuesta inválido.' });
        return;
      }
      const result = await brain.approveBrainDecision(actor, decisionId);
      broadcastBrainAffectedArea(realtime, actor.tenantId, result.affectedArea);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'brain:updated', result.decision);
      res.json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo aprobar y ejecutar la propuesta.');
    }
  });

  router.post('/api/admin/brain/decisions/:decisionId/dismiss', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const decisionId = Number(req.params.decisionId);
      if (!Number.isInteger(decisionId) || decisionId <= 0) {
        res.status(400).json({ error: 'ID de propuesta inválido.' });
        return;
      }
      const decision = await brain.dismissBrainDecision(actor, decisionId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'brain:updated', decision);
      res.json({ decision });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo descartar la propuesta.');
    }
  });
}
