import express from 'express';
import type { OrderStatus, TableStatus } from '../../src/db/repository.ts';
import { defaultServerContainer } from '../container.ts';
import type { StaffRouterDeps } from '../ports/index.ts';

export function createStaffRouter(
  deps: StaffRouterDeps = defaultServerContainer.staffRouterDeps,
): express.Router {
  const { staffOps, printer, rls, session: sessionPort, realtime, http } = deps;
  const router = express.Router();

  router.get('/api/staff/workspace', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'kitchen', 'restaurant_admin']);
      if (actor.role === 'waiter') {
        await staffOps.assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
      } else if (actor.role === 'kitchen') {
        await staffOps.assertTenantFeature(
          actor.tenantId,
          'kitchenKds',
          'Monitor de Cocina y Barra',
        );
      }
      const workspace = await staffOps.getTenantWorkspace(actor.tenantId);
      res.json(workspace);
    } catch (err) {
      http.sendRouteError(res, err, 401, 'Acceso denegado.');
    }
  });

  router.post('/api/staff/version/ack', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'kitchen', 'restaurant_admin']);
      const result = await staffOps.acknowledgeTenantVersion(actor);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'tenant:version_updated', result);
      realtime.broadcastToRoom('platform:global', 'tenant:updated', result.tenant);
      res.json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo confirmar la actualización de versión.');
    }
  });

  router.patch('/api/staff/orders/:orderId/status', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'kitchen', 'restaurant_admin']);
      const orderId = Number(req.params.orderId);
      if (!Number.isInteger(orderId) || orderId <= 0) {
        res.status(400).json({ error: 'ID de pedido inválido.' });
        return;
      }
      const status = String(req.body?.status || '') as OrderStatus;
      const supervisorPin =
        typeof req.body?.supervisorPin === 'string' ? req.body.supervisorPin : undefined;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
      const order = await staffOps.transitionOrderStatus(actor, orderId, status, {
        supervisorPin,
        reason,
      });
      realtime.broadcastToRoom(`tenant:${order.tenantId}`, 'order:status_changed', order);
      realtime.broadcastToRoom(`table:${order.qrSessionId}`, 'order:status_changed', order);
      if (status === 'Accepted' || status === 'Rejected' || status === 'Cancelled') {
        realtime.broadcastToRoom(`tenant:${order.tenantId}`, 'menu:updated', {
          reason: 'stock_sync',
          orderId: order.id,
        });
      }
      if (status === 'Cancelled') {
        realtime.broadcastToRoom(`tenant:${order.tenantId}`, 'antifraud:alert', {
          type: 'order_cancelled',
          orderId: order.id,
          tableCode: order.tableCode,
          actorEmail: actor.email,
          usedSupervisorPin: Boolean(supervisorPin),
          reason: reason || '',
        });
      }
      res.json({ order });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar el pedido.');
    }
  });

  router.patch('/api/staff/tables/:tableId/status', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
      const tableId = Number(req.params.tableId);
      if (!Number.isInteger(tableId) || tableId <= 0) {
        res.status(400).json({ error: 'ID de mesa inválido.' });
        return;
      }
      const status = String(req.body?.status || '') as TableStatus;
      if (!['available', 'browsing', 'occupied', 'attention_needed', 'reserved'].includes(status)) {
        res.status(400).json({ error: 'Estado de mesa inválido.' });
        return;
      }
      const table = await staffOps.updateTableStatus(actor, tableId, status);
      realtime.broadcastToRoom(`tenant:${table.tenantId}`, 'table:status_changed', table);
      res.json({ table });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar la mesa.');
    }
  });

  router.post('/api/staff/tables/:tableId/reset', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
      const tableId = Number(req.params.tableId);
      if (!Number.isInteger(tableId) || tableId <= 0) {
        res.status(400).json({ error: 'ID de mesa inválido.' });
        return;
      }
      const result = await staffOps.resetTableSession(actor, tableId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:reset', result.table);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', result.table);
      for (const sid of result.closedSessionIds) {
        realtime.broadcastToRoom(`table:${sid}`, 'table:reset', { tableId: result.table.id });
      }
      res.json({ table: result.table });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo resetear la mesa.');
    }
  });

  router.post('/api/staff/qr-payments/:intentId/confirm', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
      const intentId = Number(req.params.intentId);
      if (!Number.isInteger(intentId) || intentId <= 0) {
        res.status(400).json({ error: 'ID de pago QR inválido.' });
        return;
      }
      const result = await staffOps.confirmQrPaymentIntentByStaff(actor, intentId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'qr_payment:approved', result.intent);
      realtime.broadcastToRoom(
        `table:${result.intent.qrSessionId}`,
        'qr_payment:approved',
        result.intent,
      );
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'cash:updated', result.intent);
      res.json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo confirmar el cobro QR.');
    }
  });

  router.patch('/api/staff/feedback/:feedbackId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
      const feedbackId = Number(req.params.feedbackId);
      if (!Number.isInteger(feedbackId) || feedbackId <= 0) {
        res.status(400).json({ error: 'ID de feedback inválido.' });
        return;
      }
      const rawStatus = String(req.body?.status || 'resolved');
      const status = (
        rawStatus === 'new' || rawStatus === 'acknowledged' || rawStatus === 'resolved'
          ? rawStatus
          : 'resolved'
      ) as 'new' | 'acknowledged' | 'resolved';
      const staffNotes = typeof req.body?.staffNotes === 'string' ? req.body.staffNotes : undefined;
      const updated = await staffOps.updateGuestFeedbackStatus(actor, feedbackId, status, staffNotes);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'feedback:updated', updated);
      res.json({ feedback: updated });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar el feedback.');
    }
  });

  router.patch('/api/staff/table-requests/:requestId/resolve', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
      const requestId = Number(req.params.requestId);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        res.status(400).json({ error: 'ID de solicitud inválido.' });
        return;
      }
      const result = await staffOps.resolveTableRequest(actor, requestId);
      realtime.broadcastToRoom(
        `tenant:${actor.tenantId}`,
        'table_request:resolved',
        result.request,
      );
      realtime.broadcastToRoom(
        `table:${result.request.qrSessionId}`,
        'table_request:resolved',
        result.request,
      );
      if (result.table) {
        realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', result.table);
      }
      res.json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error resolviendo aviso.');
    }
  });

  router.post('/api/staff/orders/manual', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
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
      const result = await staffOps.createManualOrder(actor, {
        tableId: req.body?.tableId ? Number(req.body.tableId) : null,
        isCounter: Boolean(req.body?.isCounter),
        items,
        customerNotes: typeof req.body?.customerNotes === 'string' ? req.body.customerNotes : '',
        autoAccept: req.body?.autoAccept !== false,
        promoCode: typeof req.body?.promoCode === 'string' ? req.body.promoCode : undefined,
        idempotencyKey:
          typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      });
      if (!result.deduplicated) {
        realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'order:created', result.order);
        realtime.broadcastToRoom(`table:${result.order.qrSessionId}`, 'order:created', result.order);
        if (result.order.status === 'Accepted') {
          realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', {
            reason: 'stock_sync',
            orderId: result.order.id,
          });
        }
        if (result.table) {
          realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', result.table);
        }
      }
      res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error creando pedido manual.');
    }
  });

  router.patch('/api/staff/orders/:orderId/items', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
      const orderId = Number(req.params.orderId);
      if (!Number.isInteger(orderId) || orderId <= 0) {
        res.status(400).json({ error: 'ID de pedido inválido.' });
        return;
      }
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
      const customerNotes =
        typeof req.body?.customerNotes === 'string' ? req.body.customerNotes : undefined;
      const supervisorPin =
        typeof req.body?.supervisorPin === 'string' ? req.body.supervisorPin : undefined;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
      const order = await staffOps.editOrderItems(actor, orderId, items, customerNotes, {
        supervisorPin,
        reason,
      });
      realtime.broadcastToRoom(`tenant:${order.tenantId}`, 'order:status_changed', order);
      realtime.broadcastToRoom(`table:${order.qrSessionId}`, 'order:status_changed', order);
      if (supervisorPin) {
        realtime.broadcastToRoom(`tenant:${order.tenantId}`, 'antifraud:alert', {
          type: 'order_edited',
          orderId: order.id,
          tableCode: order.tableCode,
          actorEmail: actor.email,
          usedSupervisorPin: true,
          reason: reason || '',
        });
      }
      res.json({ order });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo editar el pedido.');
    }
  });

  router.post(
    '/api/staff/pin/switch',
    http.rateLimitMiddleware(25, 60_000),
    async (req, res) => {
      try {
        const actor = await http.requireStaffActor(req, ['waiter', 'kitchen', 'restaurant_admin']);
        const pin = String(req.body?.pin || '').trim();
        const switched = await staffOps.switchStaffSessionByPin(actor, pin);
        const token = sessionPort.signSessionToken(switched.user, 'staff');
        res.setHeader('Cache-Control', 'no-store');
        sessionPort.setSessionCookie(req, res, sessionPort.staffCookieName, token);
        res.json({
          token,
          user: switched.user,
          memberships: switched.memberships,
          switchedMembership: switched.switchedMembership,
        });
      } catch (err) {
        http.sendRouteError(res, err, 401, 'PIN de operador inválido.');
      }
    },
  );

  router.post('/api/staff/tables/move', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
      const sourceTableId = Number(req.body?.sourceTableId);
      const targetTableId = Number(req.body?.targetTableId);
      if (!Number.isInteger(sourceTableId) || !Number.isInteger(targetTableId)) {
        res.status(400).json({ error: 'Indicá mesa de origen y mesa de destino válidas.' });
        return;
      }
      const result = await staffOps.moveTableOrders(actor, sourceTableId, targetTableId);
      realtime.broadcastToRoom(
        `tenant:${actor.tenantId}`,
        'table:status_changed',
        result.sourceTable,
      );
      realtime.broadcastToRoom(
        `tenant:${actor.tenantId}`,
        'table:status_changed',
        result.targetTable,
      );
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:moved', result);
      for (const sid of result.movedQrSessionIds || []) {
        realtime.broadcastToRoom(`table:${sid}`, 'table:moved', {
          targetTableCode: result.targetTable.code,
          targetTableId: result.targetTable.id,
        });
      }
      res.json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo mover la mesa.');
    }
  });

  router.post('/api/staff/tables/merge', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
      const primaryTableId = Number(req.body?.primaryTableId);
      const secondaryTableIds = Array.isArray(req.body?.secondaryTableIds)
        ? req.body.secondaryTableIds.map(Number)
        : [];
      if (!Number.isInteger(primaryTableId) || primaryTableId <= 0) {
        res.status(400).json({ error: 'Mesa principal inválida.' });
        return;
      }
      const updatedTables = await staffOps.mergeTables(actor, primaryTableId, secondaryTableIds);
      for (const tbl of updatedTables) {
        realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', tbl);
      }
      res.json({ tables: updatedTables });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudieron unir las mesas.');
    }
  });

  router.post('/api/staff/tables/:tableId/unmerge', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['waiter', 'restaurant_admin']);
      const tableId = Number(req.params.tableId);
      if (!Number.isInteger(tableId) || tableId <= 0) {
        res.status(400).json({ error: 'ID de mesa inválido.' });
        return;
      }
      const table = await staffOps.unmergeTable(actor, tableId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', table);
      res.json({ table });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo desunir la mesa.');
    }
  });

  router.post(
    '/api/staff/print-escpos',
    http.rateLimitMiddleware(45, 60_000),
    async (req, res) => {
      try {
        const actor = await http.requireStaffActor(req, ['waiter', 'kitchen', 'restaurant_admin']);
        const station = req.body?.station === 'bar' ? 'bar' : 'kitchen';
        const rawBase64 = String(req.body?.rawBase64 || '').trim();
        if (!rawBase64) {
          res.status(400).json({ error: 'Faltan los datos del ticket para imprimir.' });
          return;
        }
        const payloadBuf = Buffer.from(rawBase64, 'base64');
        if (payloadBuf.length === 0 || payloadBuf.length > 32768) {
          res.status(400).json({ error: 'Tamaño de ticket inválido (máx 32 KB).' });
          return;
        }

        const cfg = await rls.runWithTenantRls(actor.tenantId, async () => {
          await staffOps.assertTenantFeature(
            actor.tenantId,
            'thermalPrinting',
            'Impresión Térmica de Tickets',
          );
          return staffOps.getTenantPrinterConfig(actor.tenantId);
        });
        const enabled = station === 'bar' ? cfg.barEnabled : cfg.kitchenEnabled;
        const mode = station === 'bar' ? cfg.barMode : cfg.kitchenMode;
        const host = await staffOps.assertSafePrinterTcpTarget(
          station === 'bar' ? cfg.barTcpHost : cfg.kitchenTcpHost,
        );
        const rawPort = Number(station === 'bar' ? cfg.barTcpPort : cfg.kitchenTcpPort) || 9100;
        const port =
          Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 9100;

        if (!enabled) {
          res.status(400).json({
            error: `La impresora de ${station === 'bar' ? 'Barra' : 'Cocina'} está deshabilitada.`,
          });
          return;
        }
        if (mode !== 'tcp' || !host) {
          res.status(400).json({
            error: 'La impresora seleccionada no está configurada para impresión por red local.',
          });
          return;
        }

        await printer.sendRawTicketTcp(host, port, payloadBuf);

        res.json({ ok: true, station, host, port, bytesSent: payloadBuf.length });
      } catch (err) {
        http.sendRouteError(res, err, 502, 'No se pudo enviar el ticket a la impresora de red.');
      }
    },
  );

  return router;
}
