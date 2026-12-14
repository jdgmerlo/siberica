import type express from 'express';
import type {
  FiscalEmissionMode,
  InvoiceType,
  PaymentMethod,
  TaxCondition,
} from '../../../src/db/repository.ts';
import type { AdminRouterDeps } from '../../ports/index.ts';

export function registerCashAndStockAdminRoutes(
  router: express.Router,
  deps: AdminRouterDeps,
): void {
  const { venue, settings, cash, stock, menu, realtime, http } = deps;

  // --- CASH REGISTER, FISCAL CONFIG, ELECTRONIC INVOICING & Z CLOSURES ---
  router.get('/api/admin/cash', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      await venue.assertTenantFeature(
        actor.tenantId,
        'cashAndBilling',
        'Caja Registradora y Facturación',
      );
      const selectedRegisterId = req.query.registerId ? Number(req.query.registerId) : undefined;
      const data = await cash.getCashierWorkspace(
        actor.tenantId,
        selectedRegisterId && Number.isInteger(selectedRegisterId) ? selectedRegisterId : undefined,
      );
      res.json(data);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error cargando caja.');
    }
  });

  router.put('/api/admin/cash/fiscal-config', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const config = await cash.upsertFiscalConfig(actor, {
        legalName: String(req.body?.legalName || ''),
        cuit: String(req.body?.cuit || ''),
        taxCondition: (req.body?.taxCondition || 'Responsable Inscripto') as TaxCondition,
        pointOfSale: String(req.body?.pointOfSale || '0001'),
        emissionMode: (req.body?.emissionMode || 'electronic_wsfe') as FiscalEmissionMode,
        iibb: typeof req.body?.iibb === 'string' ? req.body.iibb : '',
        activityStartDate:
          typeof req.body?.activityStartDate === 'string' ? req.body.activityStartDate : '',
        defaultVatRate: Number(req.body?.defaultVatRate ?? 21),
        allowInvoiceWithoutOpenRegister: Boolean(req.body?.allowInvoiceWithoutOpenRegister),
        afipEnvironment: req.body?.afipEnvironment === 'produccion' ? 'produccion' : 'homologacion',
        afipCertificatePem:
          typeof req.body?.afipCertificatePem === 'string' ? req.body.afipCertificatePem : undefined,
        afipPrivateKeyPem:
          typeof req.body?.afipPrivateKeyPem === 'string' ? req.body.afipPrivateKeyPem : undefined,
        clearAfipCredentials: Boolean(req.body?.clearAfipCredentials),
      });
      res.json({ fiscalConfig: config });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error guardando configuración fiscal.');
    }
  });

  router.post(
    '/api/admin/cash/test-afip',
    http.rateLimitMiddleware(15, 60_000),
    async (req, res) => {
      try {
        const actor = await http.requireStaffActor(req, ['restaurant_admin']);
        const result = await cash.runAfipConnectionTest({
          uid: actor.uid,
          email: actor.email,
          tenantId: actor.tenantId,
        });
        res.json(result);
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo probar la conexión con ARCA/AFIP.');
      }
    },
  );

  router.post('/api/admin/cash/open', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const register = await cash.openCashRegister(actor, {
        branchId: Number(req.body?.branchId),
        shiftName: typeof req.body?.shiftName === 'string' ? req.body.shiftName : 'General',
        blindDrop: Boolean(req.body?.blindDrop),
        openingAmountPesos: Number(req.body?.openingAmountPesos || 0),
        notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
      });
      res.status(201).json({ register });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error abriendo caja.');
    }
  });

  router.post('/api/admin/cash/movements', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const movement = await cash.createCashMovement(actor, {
        registerId: req.body?.registerId ? Number(req.body.registerId) : null,
        type: String(req.body?.type || '') as 'income' | 'expense',
        category: String(req.body?.category || ''),
        paymentMethod: (req.body?.paymentMethod || 'cash') as PaymentMethod,
        amountPesos: Number(req.body?.amountPesos || 0),
        description: String(req.body?.description || ''),
        clientOpId:
          typeof req.body?.clientOpId === 'string'
            ? req.body.clientOpId
            : typeof req.body?.idempotencyKey === 'string'
              ? req.body.idempotencyKey
              : undefined,
      });
      res.status(201).json({ movement });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error registrando movimiento.');
    }
  });

  router.post('/api/admin/cash/invoices', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const supervisorPin =
        typeof req.body?.supervisorPin === 'string' ? req.body.supervisorPin : undefined;
      const discountReason =
        typeof req.body?.discountReason === 'string' ? req.body.discountReason : undefined;
      const digitalReceipt =
        req.body?.digitalReceipt &&
        typeof req.body.digitalReceipt === 'object' &&
        (req.body.digitalReceipt.channel === 'whatsapp' ||
          req.body.digitalReceipt.channel === 'email')
          ? {
              channel: req.body.digitalReceipt.channel as 'whatsapp' | 'email',
              recipient: String(req.body.digitalReceipt.recipient || ''),
            }
          : undefined;
      const invoice = await cash.createInvoiceAndPayment(actor, {
        registerId: req.body?.registerId ? Number(req.body.registerId) : null,
        orderId: req.body?.orderId ? Number(req.body.orderId) : null,
        orderIds: Array.isArray(req.body?.orderIds) ? req.body.orderIds.map(Number) : undefined,
        markOrdersPaid:
          typeof req.body?.markOrdersPaid === 'boolean' ? req.body.markOrdersPaid : undefined,
        tableCode: typeof req.body?.tableCode === 'string' ? req.body.tableCode : undefined,
        invoiceType: (req.body?.invoiceType || 'Ticket X') as InvoiceType,
        customerName: typeof req.body?.customerName === 'string' ? req.body.customerName : undefined,
        customerTaxId:
          typeof req.body?.customerTaxId === 'string' ? req.body.customerTaxId : undefined,
        customerTaxCondition:
          typeof req.body?.customerTaxCondition === 'string'
            ? req.body.customerTaxCondition
            : undefined,
        paymentMethod: (req.body?.paymentMethod || 'cash') as PaymentMethod,
        payments: Array.isArray(req.body?.payments)
          ? req.body.payments.map((p: Record<string, unknown>) => ({
              method: (p.method || 'cash') as PaymentMethod,
              amountPesos: Number(p.amountPesos || 0),
              reference: typeof p.reference === 'string' ? p.reference : '',
            }))
          : undefined,
        subtotalPesos: req.body?.subtotalPesos ? Number(req.body.subtotalPesos) : undefined,
        discountPercent: req.body?.discountPercent ? Number(req.body.discountPercent) : 0,
        discountReason,
        supervisorPin,
        tipPesos: req.body?.tipPesos ? Number(req.body.tipPesos) : 0,
        notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
        digitalReceipt,
        clientOpId:
          typeof req.body?.clientOpId === 'string'
            ? req.body.clientOpId
            : typeof req.body?.idempotencyKey === 'string'
              ? req.body.idempotencyKey
              : undefined,
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'cash:updated', invoice);
      if (supervisorPin) {
        realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'antifraud:alert', {
          type: 'discount_override',
          invoiceNumber: invoice.invoiceNumber,
          actorEmail: actor.email,
          usedSupervisorPin: true,
          reason: discountReason || '',
        });
      }
      res.status(201).json({ invoice });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error emitiendo comprobante.');
    }
  });

  router.post('/api/admin/cash/invoices/:invoiceId/send-digital', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const invoiceId = Number(req.params.invoiceId);
      if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
        res.status(400).json({ error: 'ID de comprobante inválido.' });
        return;
      }
      const channel = req.body?.channel === 'email' ? 'email' : 'whatsapp';
      const recipient = String(req.body?.recipient || '');
      const result = await cash.sendDigitalInvoiceReceipt(actor, invoiceId, {
        channel,
        recipient,
      });
      res.status(201).json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo enviar el ticket digital.');
    }
  });

  router.post('/api/admin/cash/invoices/:invoiceId/credit-note', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const invoiceId = Number(req.params.invoiceId);
      if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
        res.status(400).json({ error: 'ID de comprobante inválido.' });
        return;
      }
      const supervisorPin =
        typeof req.body?.supervisorPin === 'string' ? req.body.supervisorPin : undefined;
      const reason =
        typeof req.body?.reason === 'string' ? req.body.reason : 'Anulación de comprobante';
      const creditNote = await cash.createCreditNoteForInvoice(
        actor,
        invoiceId,
        reason,
        req.body?.registerId ? Number(req.body.registerId) : null,
        supervisorPin,
      );
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'cash:updated', creditNote);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'antifraud:alert', {
        type: 'credit_note_issued',
        invoiceNumber: creditNote.invoiceNumber,
        actorEmail: actor.email,
        usedSupervisorPin: Boolean(supervisorPin),
        reason,
      });
      res.status(201).json({ invoice: creditNote });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error emitiendo Nota de Crédito.');
    }
  });

  router.post('/api/admin/cash/close', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const closed = await cash.closeCashRegister(actor, {
        registerId: Number(req.body?.registerId),
        declaredCashPesos: Number(req.body?.declaredCashPesos || 0),
        denominations: Array.isArray(req.body?.denominations)
          ? req.body.denominations.map((d: Record<string, unknown>) => ({
              denominationPesos: Number(d.denominationPesos || 0),
              quantity: Number(d.quantity || 0),
            }))
          : undefined,
        notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'cash:updated', {
        reason: 'register_closed',
        registerId: closed.id,
        differenceCents: closed.differenceCents,
      });
      if (closed.differenceCents !== 0) {
        realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'antifraud:alert', {
          type: 'cash_register_difference',
          registerId: closed.id,
          actorEmail: actor.email,
          differenceCents: closed.differenceCents,
          reason: `Diferencia de arqueo en Caja #${closed.id}`,
        });
      }
      res.json({ register: closed });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error cerrando caja.');
    }
  });

  router.get('/api/admin/cash/nightly-summary', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const rawBranch = req.query.branchId ? Number(req.query.branchId) : null;
      const rawRegister = req.query.registerId ? Number(req.query.registerId) : null;
      const branchId = rawBranch && Number.isInteger(rawBranch) && rawBranch > 0 ? rawBranch : null;
      const registerId =
        rawRegister && Number.isInteger(rawRegister) && rawRegister > 0 ? rawRegister : null;
      const payload = await stock.getNightlyCashSummary(actor.tenantId, {
        branchId,
        registerId,
      });
      res.json(payload);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo generar el Resumen Nocturno.');
    }
  });

  router.get('/api/admin/executive-pulse', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const rawBranch = req.query.branchId ? Number(req.query.branchId) : null;
      const rawRegister = req.query.registerId ? Number(req.query.registerId) : null;
      const branchId = rawBranch && Number.isInteger(rawBranch) && rawBranch > 0 ? rawBranch : null;
      const registerId =
        rawRegister && Number.isInteger(rawRegister) && rawRegister > 0 ? rawRegister : null;
      const snapshot = await stock.getExecutivePulseSnapshot(actor.tenantId, {
        branchId,
        registerId,
      });
      res.json({ snapshot });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo cargar Pulso Ejecutivo.');
    }
  });

  router.post('/api/admin/cash/closure', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const closureType = req.body?.closureType === 'X' ? 'X' : 'Z';
      const closure = await cash.createFiscalClosure(
        actor,
        closureType,
        req.body?.registerId ? Number(req.body.registerId) : null,
      );
      res.status(201).json({ closure });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error emitiendo cierre fiscal.');
    }
  });

  router.get('/api/admin/cash/export-zip', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const { filename, buffer } = await cash.generateAccountingZipForTenant(actor.tenantId);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo generar el paquete contable ZIP.');
    }
  });

  // --- SIMPLE UNIT STOCK & PORTABLE EXPORT ---
  router.get('/api/admin/stock', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const data = await stock.getSimpleStockWorkspace(actor.tenantId);
      res.json(data);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error cargando stock por unidad.');
    }
  });

  const handleUpsertSimpleStock = async (req: express.Request, res: express.Response) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const data = await stock.upsertSimpleProductStock(actor, {
        productId: Number(req.body?.productId),
        tracked: Boolean(req.body?.tracked ?? req.body?.trackStock ?? true),
        currentUnits:
          req.body?.currentUnits !== undefined ? Number(req.body.currentUnits) : undefined,
        minUnits: req.body?.minUnits !== undefined ? Number(req.body.minUnits) : undefined,
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', {
        reason: 'stock_sync',
        productId: Number(req.body?.productId),
      });
      res.json(data);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar el stock del producto.');
    }
  };

  router.put('/api/admin/stock/simple', handleUpsertSimpleStock);
  router.post('/api/admin/stock/simple', handleUpsertSimpleStock);

  router.post('/api/admin/stock/simple/adjust', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const modeRaw = String(req.body?.mode || 'restock');
      const mode = (modeRaw === 'waste' || modeRaw === 'set' ? modeRaw : 'restock') as
        | 'restock'
        | 'waste'
        | 'set';
      const data = await stock.adjustSimpleProductStock(actor, {
        productId: Number(req.body?.productId),
        mode,
        units: Number(req.body?.units ?? 0),
        notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', {
        reason: 'stock_sync',
        productId: Number(req.body?.productId),
      });
      res.json(data);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo ajustar el stock del producto.');
    }
  });

  router.patch('/api/admin/products/:productId/ai-promote', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const productId = Number(req.params.productId);
      if (!Number.isInteger(productId) || productId <= 0) {
        res.status(400).json({ error: 'ID de producto inválido.' });
        return;
      }
      const product = await menu.toggleProductAiPromoted(
        actor,
        productId,
        Boolean(req.body?.isAiPromoted),
      );
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', product);
      res.json({ product });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo actualizar el impulso en Mozo IA.');
    }
  });

  router.get('/api/admin/export-portable-data', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const payload = await settings.getTenantPortableExport(actor);
      res.json(payload);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'No se pudo generar la exportación portable.');
    }
  });
}
