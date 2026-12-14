import type express from 'express';
import type { ErrorReportStatus } from '../../../src/db/repository.ts';
import type { OwnerRouterDeps } from '../../ports/index.ts';

export function registerOwnerSettingsMaintenanceRoutes(
  router: express.Router,
  deps: OwnerRouterDeps,
): void {
  const { settings: settingsRepo, ai, scheduler, realtime, http } = deps;

  router.get('/api/owner/errors', async (req, res) => {
    try {
      await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }
    try {
      const tenantIdFilter = Number(req.query.tenantId);
      const reports = await settingsRepo.listErrorReportsForOwner(
        Number.isInteger(tenantIdFilter) && tenantIdFilter > 0 ? tenantIdFilter : null,
      );
      res.json({ reports });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error cargando reportes de fallos.',
      });
    }
  });

  router.patch('/api/owner/errors/:reportId/status', async (req, res) => {
    let ownerActor;
    try {
      ownerActor = await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
      return;
    }
    try {
      const reportId = Number(req.params.reportId);
      if (!Number.isInteger(reportId) || reportId <= 0) {
        res.status(400).json({ error: 'ID de reporte inválido.' });
        return;
      }
      const status = String(req.body?.status || '') as ErrorReportStatus;
      const report = await settingsRepo.updateErrorReportStatus(
        { uid: ownerActor.uid, email: ownerActor.email, role: 'owner' },
        reportId,
        status,
      );
      realtime.broadcastToRoom('platform:global', 'error_report:updated', report);
      if (report.tenantId) {
        realtime.broadcastToRoom(`tenant:${report.tenantId}`, 'error_report:updated', report);
      }
      res.json({ report });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo actualizar el reporte.',
      });
    }
  });

  // --- OWNER-ONLY SAAS & AI CONFIGURATION PARAMETERS ---
  router.get('/api/owner/settings', async (req, res) => {
    try {
      await http.requireOwnerActor(req);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Acceso restringido al Owner.',
      });
      return;
    }
    try {
      const settings = await settingsRepo.getSaasSettings();
      res.json({ settings });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error leyendo configuración SaaS.',
      });
    }
  });

  router.put('/api/owner/settings', async (req, res) => {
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
      const settings = await settingsRepo.updateSaasSettings(
        { uid: ownerActor.uid, email: ownerActor.email },
        req.body || {},
      );
      realtime.broadcastToRoom('platform:global', 'saas_settings:updated', settings);
      if (req.body?.systemVersion !== undefined || req.body?.systemVersionNotes !== undefined) {
        realtime.broadcastSystemVersionUpdated({
          systemVersion: settings.systemVersion,
          systemVersionNotes: settings.systemVersionNotes,
          systemVersionUpdatedAt: settings.systemVersionUpdatedAt,
        });
      }
      res.json({ settings });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo guardar la configuración.',
      });
    }
  });

  router.get('/api/owner/tenants/:tenantId/ai-settings', async (req, res) => {
    try {
      await http.requireOwnerActor(req);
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
      const snapshot = await settingsRepo.getTenantAiSettingsSnapshot(tenantId);
      res.json(snapshot);
    } catch (err) {
      http.sendRouteError(res, err, 404, 'No se pudo cargar la configuración IA del restaurante.');
    }
  });

  router.put('/api/owner/tenants/:tenantId/ai-settings', async (req, res) => {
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
      const result = await settingsRepo.updateTenantAiOverride(
        { uid: ownerActor.uid, email: ownerActor.email },
        tenantId,
        req.body || {},
      );
      realtime.broadcastToRoom('platform:global', 'tenant:updated', result.tenant);
      realtime.broadcastToRoom(`tenant:${tenantId}`, 'tenant:updated', result.tenant);
      res.json({ ...result.snapshot, tenant: result.tenant });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'No se pudo guardar la configuración IA del restaurante.',
      });
    }
  });

  const handlePublishSystemVersion = async (req: express.Request, res: express.Response) => {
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
      const settings = await settingsRepo.updateOwnerSystemVersion(
        { uid: ownerActor.uid, email: ownerActor.email },
        {
          systemVersion: String(req.body?.systemVersion || ''),
          systemVersionNotes:
            typeof req.body?.systemVersionNotes === 'string' ? req.body.systemVersionNotes : '',
        },
      );
      realtime.broadcastToRoom('platform:global', 'saas_settings:updated', settings);
      realtime.broadcastSystemVersionUpdated({
        systemVersion: settings.systemVersion,
        systemVersionNotes: settings.systemVersionNotes,
        systemVersionUpdatedAt: settings.systemVersionUpdatedAt,
      });
      res.json({
        systemVersion: settings.systemVersion,
        systemVersionNotes: settings.systemVersionNotes,
        systemVersionUpdatedAt: settings.systemVersionUpdatedAt,
        settings,
      });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo publicar la versión del sistema.');
    }
  };

  router.post('/api/owner/system-version', handlePublishSystemVersion);
  router.put('/api/owner/system-version', handlePublishSystemVersion);

  router.post(
    '/api/owner/settings/ollama-models',
    http.rateLimitMiddleware(20, 60_000),
    async (req, res) => {
      try {
        await http.requireOwnerActor(req);
      } catch (err) {
        res.status(401).json({
          error: err instanceof Error ? err.message : 'Acceso restringido al Owner.',
        });
        return;
      }
      try {
        const baseUrl = String(req.body?.baseUrl || '');
        const models = await ai.listLocalOllamaModels(baseUrl);
        res.json({ models });
      } catch (err) {
        res.status(502).json({
          error:
            err instanceof Error
              ? err.message
              : 'No se pudieron consultar los modelos en el servidor IA local.',
        });
      }
    },
  );

  router.post(
    '/api/owner/settings/test-ai',
    http.rateLimitMiddleware(20, 60_000),
    async (req, res) => {
      try {
        await http.requireOwnerActor(req);
      } catch (err) {
        res.status(401).json({
          error: err instanceof Error ? err.message : 'Acceso restringido al Owner.',
        });
        return;
      }
      try {
        const result = await ai.testAiConnection(req.body || {});
        res.json({ result });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Falló la prueba de conexión IA.',
        });
      }
    },
  );

  router.post('/api/owner/maintenance/purge-logs', async (req, res) => {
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
      const result = await settingsRepo.purgeExpiredLogsByRetention(
        req.body?.retentionDays !== undefined ? Number(req.body.retentionDays) : undefined,
      );
      console.log(
        `[SIBERICA Retention] Manual purge by ${ownerActor.email}: ${result.deletedAuditLogs} audits, ${result.deletedErrorReports} resolved error reports (retention ${result.retentionDays}d).`,
      );
      res.json({ result });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error depurando registros antiguos.',
      });
    }
  });

  router.get('/api/owner/messaging/logs', async (req, res) => {
    try {
      await http.requireOwnerActor(req);
      const deliveries = await settingsRepo.listMessageDeliveries(null);
      res.json({ deliveries });
    } catch (err) {
      http.sendRouteError(res, err, 401, 'Acceso restringido al Owner.');
    }
  });

  router.post('/api/owner/messaging/test', async (req, res) => {
    try {
      const ownerActor = await http.requireOwnerActor(req);
      const rawOverride = req.body?.smtpOverride;
      const smtpOverride =
        rawOverride && typeof rawOverride === 'object'
          ? {
              smtpHost: typeof rawOverride.smtpHost === 'string' ? rawOverride.smtpHost : undefined,
              smtpPort: Number.isFinite(Number(rawOverride.smtpPort))
                ? Number(rawOverride.smtpPort)
                : undefined,
              smtpSecure:
                typeof rawOverride.smtpSecure === 'boolean' ? rawOverride.smtpSecure : undefined,
              smtpUser: typeof rawOverride.smtpUser === 'string' ? rawOverride.smtpUser : undefined,
              smtpPass: typeof rawOverride.smtpPass === 'string' ? rawOverride.smtpPass : undefined,
              smtpFromEmail:
                typeof rawOverride.smtpFromEmail === 'string'
                  ? rawOverride.smtpFromEmail
                  : undefined,
              smtpReplyTo:
                typeof rawOverride.smtpReplyTo === 'string' ? rawOverride.smtpReplyTo : undefined,
            }
          : undefined;
      const result = await settingsRepo.sendTestMessaging(
        { uid: ownerActor.uid, email: ownerActor.email, tenantId: null },
        {
          channel: 'email',
          recipient: String(req.body?.recipient || ownerActor.email),
          message: typeof req.body?.message === 'string' ? req.body.message : undefined,
          smtpOverride,
        },
      );
      res.json({ result });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error probando envío de correo.');
    }
  });

  router.post('/api/owner/maintenance/run-scheduler', async (req, res) => {
    try {
      await http.requireOwnerActor(req);
      const result = await scheduler.runNow();
      res.json({ result });
    } catch (err) {
      http.sendRouteError(res, err, 500, 'Error ejecutando scheduler.');
    }
  });
}
