import type express from 'express';
import type { TenantPlan, TenantStatus } from '../../../src/db/repository.ts';
import type { OwnerRouterDeps } from '../../ports/index.ts';

export function registerOwnerTenantsRoutes(router: express.Router, deps: OwnerRouterDeps): void {
  const { tenants, realtime, http } = deps;

  router.get('/api/owner/overview', async (req, res) => {
    try {
      await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const overview = await tenants.getOwnerOverview();
      res.json(overview);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error cargando consola global.',
      });
    }
  });

  router.get('/api/owner/tenants/telemetry', async (req, res) => {
    try {
      await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const telemetry = await tenants.getOwnerTenantsTelemetry();
      res.json(telemetry);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error cargando telemetría de restaurantes.',
      });
    }
  });

  router.post('/api/owner/tenants', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const created = await tenants.createTenantWithDefaults(
        { uid: ownerActor.uid, email: ownerActor.email },
        {
          name: String(req.body?.name || ''),
          city: String(req.body?.city || ''),
          plan: (req.body?.plan || 'Pro') as TenantPlan,
          branchName: typeof req.body?.branchName === 'string' ? req.body.branchName : undefined,
          branchAddress:
            typeof req.body?.branchAddress === 'string' ? req.body.branchAddress : undefined,
          adminEmail: String(req.body?.adminEmail || ''),
          adminPassword: String(req.body?.adminPassword ?? req.body?.password ?? ''),
        },
      );
      realtime.broadcastToRoom('platform:global', 'tenant:updated', created.tenant);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo crear el restaurante.',
      });
    }
  });

  router.post('/api/owner/tenants/:tenantId/credentials', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const tenantId = Number(req.params.tenantId);
      if (!Number.isInteger(tenantId) || tenantId <= 0 || !(await tenants.tenantExists(tenantId))) {
        res.status(404).json({ error: 'Restaurante no encontrado.' });
        return;
      }
      const membership = await tenants.createOrUpdateTenantUserPassword(
        { uid: ownerActor.uid, email: ownerActor.email, role: 'owner' },
        {
          tenantId,
          email: String(req.body?.email || ''),
          password: String(req.body?.password || ''),
          role: 'restaurant_admin',
        },
      );
      res.status(201).json({ membership });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Error guardando credenciales.',
      });
    }
  });

  router.patch('/api/owner/tenants/:tenantId/status', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const tenantId = Number(req.params.tenantId);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        res.status(400).json({ error: 'ID de restaurante inválido.' });
        return;
      }
      const status = String(req.body?.status || '') as TenantStatus;
      if (!['active', 'suspended'].includes(status)) {
        res.status(400).json({ error: 'Estado de restaurante inválido.' });
        return;
      }
      const tenant = await tenants.updateTenantStatus(
        { uid: ownerActor.uid, email: ownerActor.email },
        tenantId,
        status,
      );
      realtime.broadcastToRoom('platform:global', 'tenant:updated', tenant);
      realtime.broadcastToRoom(`tenant:${tenantId}`, 'tenant:updated', tenant);
      res.json({ tenant });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Error actualizando restaurante.',
      });
    }
  });

  router.patch('/api/owner/tenants/:tenantId', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const tenantId = Number(req.params.tenantId);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        res.status(400).json({ error: 'ID de restaurante inválido.' });
        return;
      }

      const result = await tenants.updateTenantDetails(
        { uid: ownerActor.uid, email: ownerActor.email },
        tenantId,
        {
          name: typeof req.body?.name === 'string' ? req.body.name : undefined,
          city: typeof req.body?.city === 'string' ? req.body.city : undefined,
          slug: typeof req.body?.slug === 'string' ? req.body.slug : undefined,
          currency: typeof req.body?.currency === 'string' ? req.body.currency : undefined,
          billingEmail:
            typeof req.body?.billingEmail === 'string' ? req.body.billingEmail : undefined,
          plan: typeof req.body?.plan === 'string' ? (req.body.plan as TenantPlan) : undefined,
          status:
            typeof req.body?.status === 'string'
              ? (req.body.status as TenantStatus)
              : undefined,
          branchName: typeof req.body?.branchName === 'string' ? req.body.branchName : undefined,
          branchAddress:
            typeof req.body?.branchAddress === 'string' ? req.body.branchAddress : undefined,
          branchPhone:
            typeof req.body?.branchPhone === 'string' ? req.body.branchPhone : undefined,
        },
      );
      realtime.broadcastToRoom('platform:global', 'tenant:updated', result.tenant);
      realtime.broadcastToRoom(`tenant:${tenantId}`, 'tenant:updated', result.tenant);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'No se pudieron actualizar los datos del restaurante.',
      });
    }
  });

  router.post('/api/owner/tenants/:tenantId/reset', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const tenantId = Number(req.params.tenantId);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        res.status(400).json({ error: 'ID de restaurante inválido.' });
        return;
      }

      const result = await tenants.resetTenantToDefaults(
        { uid: ownerActor.uid, email: ownerActor.email },
        tenantId,
      );
      realtime.broadcastToRoom('platform:global', 'tenant:reset', {
        tenantId,
        tenant: result.tenant,
      });
      realtime.broadcastToRoom(`tenant:${tenantId}`, 'tenant:reset', { tenantId });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error ? err.message : 'No se pudo reestablecer la base del restaurante.',
      });
    }
  });

  router.delete('/api/owner/tenants/:tenantId', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }

    try {
      const tenantId = Number(req.params.tenantId);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        res.status(400).json({ error: 'ID de restaurante inválido.' });
        return;
      }

      const result = await tenants.deleteTenantPermanently(
        { uid: ownerActor.uid, email: ownerActor.email },
        tenantId,
      );
      realtime.broadcastToRoom('platform:global', 'tenant:deleted', { tenantId });
      realtime.broadcastToRoom(`tenant:${tenantId}`, 'tenant:deleted', { tenantId });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo eliminar el restaurante.',
      });
    }
  });
}
