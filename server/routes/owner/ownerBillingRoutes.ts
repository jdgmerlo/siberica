import type express from 'express';
import type { BillingCycle, SubscriptionStatus } from '../../../src/db/repository.ts';
import type { OwnerRouterDeps } from '../../ports/index.ts';

export function registerOwnerBillingRoutes(router: express.Router, deps: OwnerRouterDeps): void {
  const { plansBilling, realtime, http } = deps;

  router.post('/api/owner/plan-requests/:requestId/approve', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }
    try {
      const requestId = Number(req.params.requestId);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        res.status(400).json({ error: 'ID de solicitud inválido.' });
        return;
      }
      const reviewNotes =
        typeof req.body?.reviewNotes === 'string' ? req.body.reviewNotes : undefined;
      const result = await plansBilling.approvePlanChangeRequest(
        { uid: ownerActor.uid, email: ownerActor.email },
        requestId,
        reviewNotes,
      );
      realtime.broadcastToRoom('platform:global', 'plan_change_request:updated', result.request);
      realtime.broadcastToRoom('platform:global', 'tenant:updated', result.tenant);
      realtime.broadcastToRoom(
        `tenant:${result.tenant.id}`,
        'plan_change_request:updated',
        result.request,
      );
      realtime.broadcastToRoom(
        `tenant:${result.tenant.id}`,
        'tenant:subscription_updated',
        result.entitlements,
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo aprobar el cambio de plan.',
      });
    }
  });

  router.post('/api/owner/plan-requests/:requestId/reject', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }
    try {
      const requestId = Number(req.params.requestId);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        res.status(400).json({ error: 'ID de solicitud inválido.' });
        return;
      }
      const reviewNotes =
        typeof req.body?.reviewNotes === 'string' ? req.body.reviewNotes : undefined;
      const result = await plansBilling.rejectPlanChangeRequest(
        { uid: ownerActor.uid, email: ownerActor.email },
        requestId,
        reviewNotes,
      );
      realtime.broadcastToRoom('platform:global', 'plan_change_request:updated', result.request);
      realtime.broadcastToRoom(
        `tenant:${result.request.tenantId}`,
        'plan_change_request:updated',
        result.request,
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo rechazar el cambio de plan.',
      });
    }
  });

  router.get('/api/owner/plans', async (req, res) => {
    try {
      await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Acceso restringido al Owner.',
      });
      return;
    }
    try {
      const plans = await plansBilling.listSaasPlans(false);
      res.json({ plans });
    } catch (err) {
      http.sendRouteError(res, err, 500, 'Error cargando planes SaaS.');
    }
  });

  router.put('/api/owner/plans/:planId', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Acceso restringido al Owner.',
      });
      return;
    }
    try {
      const planId = Number(req.params.planId);
      if (!Number.isInteger(planId) || planId <= 0) {
        res.status(400).json({ error: 'ID de plan inválido.' });
        return;
      }
      const plan = await plansBilling.updateSaasPlan(
        { uid: ownerActor.uid, email: ownerActor.email },
        planId,
        req.body || {},
      );
      realtime.broadcastPlanUpdated(plan);
      res.json({ plan });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo guardar el plan SaaS.');
    }
  });

  router.patch('/api/owner/tenants/:tenantId/subscription', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Acceso restringido al Owner.',
      });
      return;
    }
    try {
      const tenantId = Number(req.params.tenantId);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        res.status(400).json({ error: 'ID de restaurante inválido.' });
        return;
      }
      const tenant = await plansBilling.ownerUpdateTenantPlanAndBilling(
        { uid: ownerActor.uid, email: ownerActor.email },
        tenantId,
        {
          plan: typeof req.body?.plan === 'string' ? req.body.plan : undefined,
          subscriptionStatus: req.body?.subscriptionStatus as SubscriptionStatus | undefined,
          billingCycle: req.body?.billingCycle as BillingCycle | undefined,
          extendDays: req.body?.extendDays !== undefined ? Number(req.body.extendDays) : undefined,
          autoRenew: typeof req.body?.autoRenew === 'boolean' ? req.body.autoRenew : undefined,
        },
      );
      realtime.broadcastToRoom('platform:global', 'tenant:updated', tenant);
      realtime.broadcastToRoom(`tenant:${tenant.id}`, 'tenant:subscription_updated', tenant);
      res.json({ tenant });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error actualizando plan/suscripción del restaurante.');
    }
  });

  router.post('/api/owner/billing/run-cycle', async (req, res) => {
    try {
      await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Acceso restringido al Owner.',
      });
      return;
    }
    try {
      const summary = await plansBilling.runSubscriptionRenewalCycle();
      realtime.broadcastToRoom('platform:global', 'billing:cycle_completed', summary);
      res.json({ summary });
    } catch (err) {
      http.sendRouteError(res, err, 500, 'Error ejecutando ciclo de renovaciones.');
    }
  });

  router.patch('/api/owner/leads/:leadId/status', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }
    try {
      const leadId = Number(req.params.leadId);
      if (!Number.isInteger(leadId) || leadId <= 0) {
        res.status(400).json({ error: 'ID de lead inválido.' });
        return;
      }
      const status = String(req.body?.status || '') as 'new' | 'contacted' | 'converted';
      const lead = await plansBilling.updateSaasLeadStatus(
        { uid: ownerActor.uid, email: ownerActor.email },
        leadId,
        status,
      );
      res.json({ lead });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar la consulta comercial.');
    }
  });
}
