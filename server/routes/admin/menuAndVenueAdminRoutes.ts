import type express from 'express';
import type { ReservationStatus } from '../../../src/db/repository.ts';
import type { AdminRouterDeps } from '../../ports/index.ts';

export function registerMenuAndVenueAdminRoutes(
  router: express.Router,
  deps: AdminRouterDeps,
): void {
  const { menu, venue, geocoder, realtime, http } = deps;

  // --- MENU: CATEGORIES & PRODUCTS ---
  router.post('/api/admin/categories', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const category = await menu.createCategory(actor, String(req.body?.name || ''));
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', category);
      res.status(201).json({ category });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error creando categoría.' });
    }
  });

  router.patch('/api/admin/categories/:categoryId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const categoryId = Number(req.params.categoryId);
      if (!Number.isInteger(categoryId) || categoryId <= 0) {
        res.status(400).json({ error: 'ID de categoría inválido.' });
        return;
      }
      const category = await menu.updateCategory(actor, categoryId, String(req.body?.name || ''));
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', category);
      res.json({ category });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error editando categoría.' });
    }
  });

  router.delete('/api/admin/categories/:categoryId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const categoryId = Number(req.params.categoryId);
      if (!Number.isInteger(categoryId) || categoryId <= 0) {
        res.status(400).json({ error: 'ID de categoría inválido.' });
        return;
      }
      const deleted = await menu.deleteCategory(actor, categoryId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', deleted);
      res.json(deleted);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error eliminando categoría.' });
    }
  });

  router.post('/api/admin/products', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const product = await menu.createProduct(actor, {
        categoryId: Number(req.body?.categoryId),
        name: String(req.body?.name || ''),
        description: String(req.body?.description || ''),
        pricePesos: Number(req.body?.pricePesos || 0),
        costPesos: req.body?.costPesos !== undefined ? Number(req.body.costPesos) : undefined,
        ingredients: Array.isArray(req.body?.ingredients) ? req.body.ingredients.map(String) : [],
        allergens: Array.isArray(req.body?.allergens) ? req.body.allergens.map(String) : [],
        prepMinutes: Number(req.body?.prepMinutes || 15),
        imageUrl: typeof req.body?.imageUrl === 'string' ? req.body.imageUrl : '',
        station: req.body?.station === 'bar' ? 'bar' : 'kitchen',
        isCombo: Boolean(req.body?.isCombo),
        comboGroupsJson: Array.isArray(req.body?.comboGroupsJson) ? req.body.comboGroupsJson : [],
        variantsJson: Array.isArray(req.body?.variantsJson) ? req.body.variantsJson : [],
        modifierGroupsJson: Array.isArray(req.body?.modifierGroupsJson)
          ? req.body.modifierGroupsJson
          : [],
      });
      realtime.broadcastToRoom(`tenant:${product.tenantId}`, 'menu:updated', product);
      res.status(201).json({ product });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error creando producto.');
    }
  });

  router.patch('/api/admin/products/:productId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const productId = Number(req.params.productId);
      if (!Number.isInteger(productId) || productId <= 0) {
        res.status(400).json({ error: 'ID de producto inválido.' });
        return;
      }
      const product = await menu.updateProduct(actor, productId, {
        categoryId: Number(req.body?.categoryId),
        name: String(req.body?.name || ''),
        description: String(req.body?.description || ''),
        pricePesos: Number(req.body?.pricePesos || 0),
        costPesos: req.body?.costPesos !== undefined ? Number(req.body.costPesos) : undefined,
        ingredients: Array.isArray(req.body?.ingredients) ? req.body.ingredients.map(String) : [],
        allergens: Array.isArray(req.body?.allergens) ? req.body.allergens.map(String) : [],
        prepMinutes: Number(req.body?.prepMinutes || 15),
        imageUrl: typeof req.body?.imageUrl === 'string' ? req.body.imageUrl : '',
        station: req.body?.station === 'bar' ? 'bar' : 'kitchen',
        isCombo: typeof req.body?.isCombo === 'boolean' ? req.body.isCombo : undefined,
        comboGroupsJson: Array.isArray(req.body?.comboGroupsJson)
          ? req.body.comboGroupsJson
          : undefined,
        variantsJson: Array.isArray(req.body?.variantsJson) ? req.body.variantsJson : [],
        modifierGroupsJson: Array.isArray(req.body?.modifierGroupsJson)
          ? req.body.modifierGroupsJson
          : [],
      });
      realtime.broadcastToRoom(`tenant:${product.tenantId}`, 'menu:updated', product);
      res.json({ product });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error actualizando plato.');
    }
  });

  router.delete('/api/admin/products/:productId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const productId = Number(req.params.productId);
      if (!Number.isInteger(productId) || productId <= 0) {
        res.status(400).json({ error: 'ID de producto inválido.' });
        return;
      }
      const deleted = await menu.deleteProduct(actor, productId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'menu:updated', deleted);
      res.json(deleted);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error eliminando plato.' });
    }
  });

  router.patch('/api/admin/products/:productId/availability', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const productId = Number(req.params.productId);
      if (!Number.isInteger(productId) || productId <= 0) {
        res.status(400).json({ error: 'ID de producto inválido.' });
        return;
      }
      const isAvailable = Boolean(req.body?.isAvailable);
      const product = await menu.toggleProductAvailability(actor, productId, isAvailable);
      realtime.broadcastToRoom(`tenant:${product.tenantId}`, 'menu:updated', product);
      res.json({ product });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Error actualizando disponibilidad.',
      });
    }
  });

  // --- BRANCHES, GEOCODING, DINING ROOMS & TABLES ---
  router.post('/api/admin/branches', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const branch = await venue.createBranch(actor, {
        name: String(req.body?.name || ''),
        address: typeof req.body?.address === 'string' ? req.body.address : '',
        phone: typeof req.body?.phone === 'string' ? req.body.phone : '',
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', branch);
      res.status(201).json({ branch });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error creando sucursal.');
    }
  });

  router.patch('/api/admin/branches/:branchId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const branchId = Number(req.params.branchId);
      if (!Number.isInteger(branchId) || branchId <= 0) {
        res.status(400).json({ error: 'ID de sucursal inválido.' });
        return;
      }
      const parseCoord = (v: unknown): number | null | undefined => {
        if (v === undefined) return undefined;
        if (v === null || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : Number.NaN;
      };
      const branch = await venue.updateBranch(actor, branchId, {
        name: typeof req.body?.name === 'string' ? req.body.name : undefined,
        address: typeof req.body?.address === 'string' ? req.body.address : undefined,
        phone: typeof req.body?.phone === 'string' ? req.body.phone : undefined,
        isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
        isOpenNow: typeof req.body?.isOpenNow === 'boolean' ? req.body.isOpenNow : undefined,
        latitude: parseCoord(req.body?.latitude),
        longitude: parseCoord(req.body?.longitude),
        cuisineTag: typeof req.body?.cuisineTag === 'string' ? req.body.cuisineTag : undefined,
        discoveryBio:
          typeof req.body?.discoveryBio === 'string' ? req.body.discoveryBio : undefined,
        coverImageUrl:
          typeof req.body?.coverImageUrl === 'string' ? req.body.coverImageUrl : undefined,
        flashHappyHourEnabled:
          typeof req.body?.flashHappyHourEnabled === 'boolean'
            ? req.body.flashHappyHourEnabled
            : undefined,
        flashOccupancyThresholdPct:
          req.body?.flashOccupancyThresholdPct !== undefined
            ? Number(req.body.flashOccupancyThresholdPct)
            : undefined,
        flashOfferLabel:
          typeof req.body?.flashOfferLabel === 'string' ? req.body.flashOfferLabel : undefined,
        flashDurationHours:
          req.body?.flashDurationHours !== undefined
            ? Number(req.body.flashDurationHours)
            : undefined,
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', branch);
      res.json({ branch });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error editando sucursal.');
    }
  });

  router.post(
    '/api/admin/branches/:branchId/geocode',
    http.rateLimitMiddleware(30, 60_000),
    async (req, res) => {
      try {
        const actor = await http.requireStaffActor(req, ['restaurant_admin']);
        await venue.assertTenantFeature(
          actor.tenantId,
          'discoveryFeed',
          'App "SIBERICA Go" (Geolocalización y Red Social)',
        );
        const branchId = Number(req.params.branchId);
        if (!Number.isInteger(branchId) || branchId <= 0) {
          res.status(400).json({ error: 'ID de sucursal inválido.' });
          return;
        }
        await venue.assertBranchBelongsToTenant(actor.tenantId, branchId);
        const address = String(req.body?.address || '').trim();
        if (address.length < 3 || address.length > 220) {
          res.status(400).json({ error: 'Ingresá una dirección válida para ubicar en el mapa.' });
          return;
        }

        const geocoded = await geocoder.geocodeAddress(address);
        res.json(geocoded);
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo geolocalizar la dirección.');
      }
    },
  );

  router.post('/api/admin/dining-rooms', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const room = await venue.createDiningRoom(
        actor,
        Number(req.body?.branchId),
        String(req.body?.name || ''),
      );
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', room);
      res.status(201).json({ room });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error creando sala.' });
    }
  });

  router.patch('/api/admin/dining-rooms/:roomId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const roomId = Number(req.params.roomId);
      if (!Number.isInteger(roomId) || roomId <= 0) {
        res.status(400).json({ error: 'ID de sala inválido.' });
        return;
      }
      const room = await venue.updateDiningRoom(actor, roomId, String(req.body?.name || ''));
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', room);
      res.json({ room });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error editando sala.' });
    }
  });

  router.delete('/api/admin/dining-rooms/:roomId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const roomId = Number(req.params.roomId);
      if (!Number.isInteger(roomId) || roomId <= 0) {
        res.status(400).json({ error: 'ID de sala inválido.' });
        return;
      }
      const deleted = await venue.deleteDiningRoom(actor, roomId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', deleted);
      res.json(deleted);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error eliminando sala.' });
    }
  });

  router.post('/api/admin/tables', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const table = await venue.createTable(actor, {
        diningRoomId: Number(req.body?.diningRoomId),
        code: String(req.body?.code || ''),
        seats: Number(req.body?.seats || 4),
      });
      realtime.broadcastToRoom(`tenant:${table.tenantId}`, 'table:status_changed', table);
      res.status(201).json({ table });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error creando mesa.');
    }
  });

  router.patch('/api/admin/tables/:tableId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const tableId = Number(req.params.tableId);
      if (!Number.isInteger(tableId) || tableId <= 0) {
        res.status(400).json({ error: 'ID de mesa inválido.' });
        return;
      }
      const table = await venue.updateTable(actor, tableId, {
        code: typeof req.body?.code === 'string' ? req.body.code : undefined,
        seats: req.body?.seats !== undefined ? Number(req.body.seats) : undefined,
        diningRoomId:
          req.body?.diningRoomId !== undefined ? Number(req.body.diningRoomId) : undefined,
      });
      realtime.broadcastToRoom(`tenant:${table.tenantId}`, 'table:status_changed', table);
      res.json({ table });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error editando mesa.' });
    }
  });

  router.delete('/api/admin/tables/:tableId', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const tableId = Number(req.params.tableId);
      if (!Number.isInteger(tableId) || tableId <= 0) {
        res.status(400).json({ error: 'ID de mesa inválido.' });
        return;
      }
      const deleted = await venue.deleteTable(actor, tableId);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', deleted);
      res.json(deleted);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error eliminando mesa.' });
    }
  });

  // --- RESERVATIONS ---
  router.post('/api/admin/reservations', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin']);
      const result = await venue.createReservation(actor, {
        tableId: Number(req.body?.tableId),
        customerName: String(req.body?.customerName || ''),
        customerPhone: typeof req.body?.customerPhone === 'string' ? req.body.customerPhone : '',
        partySize: Number(req.body?.partySize || 2),
        reservedFor: String(req.body?.reservedFor || ''),
        notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
      });
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'reservation:updated', result.reservation);
      if (result.table) {
        realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', result.table);
      }
      res.status(201).json(result);
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error creando reserva.');
    }
  });

  router.patch('/api/admin/reservations/:reservationId/status', async (req, res) => {
    try {
      const actor = await http.requireStaffActor(req, ['restaurant_admin', 'waiter']);
      const reservationId = Number(req.params.reservationId);
      if (!Number.isInteger(reservationId) || reservationId <= 0) {
        res.status(400).json({ error: 'ID de reserva inválido.' });
        return;
      }
      const status = String(req.body?.status || '') as ReservationStatus;
      const result = await venue.updateReservationStatus(actor, reservationId, status);
      realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'reservation:updated', result.reservation);
      if (result.table) {
        realtime.broadcastToRoom(`tenant:${actor.tenantId}`, 'table:status_changed', result.table);
      }
      for (const sid of result.closedSessionIds) {
        realtime.broadcastToRoom(`table:${sid}`, 'table:reset', { tableId: result.table?.id });
      }
      res.json({ reservation: result.reservation, table: result.table });
    } catch (err) {
      http.sendRouteError(res, err, 400, 'Error actualizando reserva.');
    }
  });
}
