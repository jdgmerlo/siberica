import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import { signRestaurantSessionToken, verifyRestaurantSessionToken } from '../server/authSession.ts';
import { isTrustedCorsOrWsOrigin } from '../server/httpContext.ts';
import type { WsHubAuthPort } from '../server/ports/index.ts';
import {
  attachWebSocketServer,
  broadcastPlanUpdated,
  broadcastSystemVersionUpdated,
  broadcastToRoom,
} from '../server/wsHub.ts';

interface WsEventEnvelope {
  event: string;
  payload?: unknown;
  room?: string;
  rooms?: string[];
  timestamp?: string;
}

function createMessageQueue(ws: WebSocket) {
  const queue: WsEventEnvelope[] = [];
  const waiters: Array<(msg: WsEventEnvelope) => void> = [];

  ws.on('message', (raw) => {
    const parsed = JSON.parse(raw.toString()) as WsEventEnvelope;
    const waiter = waiters.shift();
    if (waiter) {
      waiter(parsed);
    } else {
      queue.push(parsed);
    }
  });

  return {
    next(timeoutMs = 2000): Promise<WsEventEnvelope> {
      const queued = queue.shift();
      if (queued) return Promise.resolve(queued);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(onMsg);
          if (idx >= 0) waiters.splice(idx, 1);
          reject(new Error(`Timeout waiting for WebSocket message after ${timeoutMs}ms`));
        }, timeoutMs);
        const onMsg = (msg: WsEventEnvelope) => {
          clearTimeout(timer);
          resolve(msg);
        };
        waiters.push(onMsg);
      });
    },
    async expectNoMessage(waitMs = 150): Promise<void> {
      if (queue.length > 0) {
        throw new Error(`Unexpected queued WS message: ${JSON.stringify(queue[0])}`);
      }
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.indexOf(onMsg);
          if (idx >= 0) waiters.splice(idx, 1);
          resolve();
        }, waitMs);
        const onMsg = (msg: WsEventEnvelope) => {
          clearTimeout(timer);
          reject(new Error(`Expected no WS message, got: ${JSON.stringify(msg)}`));
        };
        waiters.push(onMsg);
      });
    },
  };
}

function openWs(url: string, headers?: Record<string, string>): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined);
    ws.once('open', () => resolve(ws));
    ws.once('error', (err) => reject(err));
  });
}

function closeWs(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.CLOSED) return Promise.resolve();
  return new Promise((resolve) => {
    ws.once('close', () => resolve());
    ws.close();
  });
}

test('SIBERICA WebSocket Hub End-to-End Integration Suite', async (t) => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end('ok');
  });

  const mockAuthPort: WsHubAuthPort = {
    isTrustedOrigin: (origin, host) => isTrustedCorsOrWsOrigin(origin, host),
    verifySessionToken: (token, expectedScope) =>
      verifyRestaurantSessionToken(token, expectedScope),
    async isGlobalOwnerActive(email) {
      return email === 'owner@siberica.test';
    },
    async getUserMembershipForTenant(email, tenantId) {
      if (email === 'staff-t1@siberica.test' && tenantId === 101) {
        return { tenantId: 101, role: 'restaurant_admin' } as Awaited<
          ReturnType<WsHubAuthPort['getUserMembershipForTenant']>
        >;
      }
      if (email === 'waiter-t2@siberica.test' && tenantId === 202) {
        return { tenantId: 202, role: 'waiter' } as Awaited<
          ReturnType<WsHubAuthPort['getUserMembershipForTenant']>
        >;
      }
      return null;
    },
    async getQRSessionById(qrSessionId) {
      if (qrSessionId === 'qr-sess-101-mesa-1') {
        return {
          id: 'qr-sess-101-mesa-1',
          token: 'qr-tok-101',
          tenantId: 101,
          branchId: 1,
          tableId: 10,
          tableCode: 'M-01',
          isClosed: false,
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
          messagesJson: [],
        };
      }
      return null;
    },
  };

  const wss = attachWebSocketServer(server, mockAuthPort);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const wsUrl = `ws://127.0.0.1:${address.port}/ws`;

  t.after(async () => {
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore
      }
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  await t.test('1. Ping/pong heartbeat and origin validation (trusted vs untrusted)', async () => {
    // Untrusted origin must fail handshake with 403
    await assert.rejects(
      () => openWs(wsUrl, { Origin: 'https://evil-attacker.example.com' }),
      /403|Unexpected server response/,
    );

    const ws = await openWs(wsUrl, { Origin: `http://127.0.0.1:${address.port}` });
    const q = createMessageQueue(ws);
    ws.send(JSON.stringify({ type: 'ping' }));
    const pong = await q.next();
    assert.equal(pong.event, 'ws:pong');
    await closeWs(ws);
  });

  await t.test('2. Public plans room subscribes cleanly and isolates tenant broadcasts', async () => {
    const ws = await openWs(wsUrl);
    const q = createMessageQueue(ws);
    ws.send(JSON.stringify({ type: 'subscribe_public_plans' }));
    const ready = await q.next();
    assert.equal(ready.event, 'ws:ready');
    assert.equal(ready.room, 'public:plans');

    broadcastPlanUpdated({ id: 2, code: 'Pro', priceMonthlyCents: 5490000 });
    const planEvt = await q.next();
    assert.equal(planEvt.event, 'plan:updated');

    // Tenant-private event must NOT reach public_plans client
    broadcastToRoom('tenant:101', 'order:created', { id: 999 });
    await q.expectNoMessage();
    await closeWs(ws);
  });

  await t.test('3. Diner table room receives table events + sanitized menu_refresh without private leaks', async () => {
    const validWs = await openWs(wsUrl);
    const q = createMessageQueue(validWs);
    validWs.send(JSON.stringify({ type: 'subscribe_table', qrSessionId: 'qr-sess-101-mesa-1' }));
    const ready = await q.next();
    assert.equal(ready.event, 'ws:ready');
    assert.equal(ready.room, 'table:qr-sess-101-mesa-1');

    // Table-specific order & move events arrive
    broadcastToRoom('table:qr-sess-101-mesa-1', 'order:created', { id: 700, tableCode: 'M-01' });
    const orderEvt = await q.next();
    assert.equal(orderEvt.event, 'order:created');

    broadcastToRoom('table:qr-sess-101-mesa-1', 'table:moved', { targetTableCode: 'M-05' });
    const moveEvt = await q.next();
    assert.equal(moveEvt.event, 'table:moved');

    // Tenant menu:updated fans out sanitized refresh signal to diners without leaking ingredient secrets
    broadcastToRoom('tenant:101', 'menu:updated', {
      reason: 'ingredient_stock_updated',
      internalCostCents: 12345,
    });
    const menuEvt = await q.next();
    assert.equal(menuEvt.event, 'menu:updated');
    assert.deepEqual(menuEvt.payload, { reason: 'menu_refresh' });

    // Private tenant events (cash, antifraud, other orders) NEVER leak to diner socket
    broadcastToRoom('tenant:101', 'antifraud:alert', { type: 'order_cancelled', orderId: 700 });
    broadcastToRoom('tenant:101', 'cash:updated', { totalCents: 50000 });
    await q.expectNoMessage();
    await closeWs(validWs);

    // Invalid/expired QR session returns ws:unauthorized
    const badWs = await openWs(wsUrl);
    const badQ = createMessageQueue(badWs);
    badWs.send(JSON.stringify({ type: 'subscribe_table', qrSessionId: 'expired-or-fake' }));
    const unauth = await badQ.next();
    assert.equal(unauth.event, 'ws:unauthorized');
    await closeWs(badWs);
  });

  await t.test('4. Retired waitlist frames and malformed payloads are ignored cleanly without breaking live subscriptions', async () => {
    const staffTokenT1 = signRestaurantSessionToken(
      { uid: 'u-1', email: 'staff-t1@siberica.test', displayName: 'Admin T1' },
      'staff',
    );
    const ws = await openWs(wsUrl);
    const q = createMessageQueue(ws);

    // Malformed / legacy subscribe_waitlist messages must not crash socket
    ws.send('not-valid-json');
    ws.send(JSON.stringify({ type: 'subscribe_waitlist', trackingToken: 'legacy-token' }));
    await q.expectNoMessage();

    // Valid tenant staff subscription still connects and receives cash/stock events afterwards
    ws.send(
      JSON.stringify({ type: 'subscribe_staff', scope: 'tenant', tenantId: 101, token: staffTokenT1 }),
    );
    const ready = await q.next();
    assert.equal(ready.event, 'ws:ready');
    assert.deepEqual(ready.rooms, ['tenant:101']);

    broadcastToRoom('tenant:101', 'cash:updated', { shiftId: 7 });
    const cashEvt = await q.next();
    assert.equal(cashEvt.event, 'cash:updated');
    await closeWs(ws);
  });

  await t.test('5. Staff and Owner scopes enforce JWT role + tenant isolation + brute-force close', async () => {
    const staffTokenT1 = signRestaurantSessionToken(
      { uid: 'u-1', email: 'staff-t1@siberica.test', displayName: 'Admin T1' },
      'staff',
    );
    const waiterTokenT2 = signRestaurantSessionToken(
      { uid: 'u-2', email: 'waiter-t2@siberica.test', displayName: 'Waiter T2' },
      'staff',
    );
    const ownerToken = signRestaurantSessionToken(
      { uid: 'own-1', email: 'owner@siberica.test', displayName: 'Owner' },
      'owner',
    );

    const wsT1 = await openWs(wsUrl);
    const qT1 = createMessageQueue(wsT1);
    wsT1.send(
      JSON.stringify({ type: 'subscribe_staff', scope: 'tenant', tenantId: 101, token: staffTokenT1 }),
    );
    const readyT1 = await qT1.next();
    assert.equal(readyT1.event, 'ws:ready');
    assert.deepEqual(readyT1.rooms, ['tenant:101']);

    const wsT2 = await openWs(wsUrl);
    const qT2 = createMessageQueue(wsT2);
    wsT2.send(
      JSON.stringify({ type: 'subscribe_staff', scope: 'tenant', tenantId: 202, token: waiterTokenT2 }),
    );
    const readyT2 = await qT2.next();
    assert.equal(readyT2.event, 'ws:ready');
    assert.deepEqual(readyT2.rooms, ['tenant:202']);

    const wsOwner = await openWs(wsUrl);
    const qOwner = createMessageQueue(wsOwner);
    wsOwner.send(JSON.stringify({ type: 'subscribe_staff', scope: 'owner', token: ownerToken }));
    const readyOwner = await qOwner.next();
    assert.equal(readyOwner.event, 'ws:ready');
    assert.deepEqual(readyOwner.rooms, ['platform:global']);

    // Cross-tenant isolation check
    broadcastToRoom('tenant:101', 'order:created', { id: 1, tenantId: 101 });
    assert.equal((await qT1.next()).event, 'order:created');
    await qT2.expectNoMessage();
    await qOwner.expectNoMessage();

    // Global version update fans out to staff and owner
    broadcastSystemVersionUpdated({
      systemVersion: '2.5.0',
      systemVersionNotes: 'WS verified',
      systemVersionUpdatedAt: new Date().toISOString(),
    });
    assert.equal((await qT1.next()).event, 'saas:version_updated');
    assert.equal((await qT2.next()).event, 'saas:version_updated');
    assert.equal((await qOwner.next()).event, 'saas:version_updated');

    await closeWs(wsT1);
    await closeWs(wsT2);
    await closeWs(wsOwner);

    // Staff token cannot join owner room, and 5 invalid auth attempts force-close socket 1008
    const attackWs = await openWs(wsUrl);
    const attackQ = createMessageQueue(attackWs);
    const closedPromise = new Promise<number>((resolve) => {
      attackWs.once('close', (code) => resolve(code));
    });
    for (let i = 0; i < 5; i++) {
      attackWs.send(
        JSON.stringify({ type: 'subscribe_staff', scope: 'owner', token: staffTokenT1 }),
      );
      const msg = await attackQ.next();
      assert.equal(msg.event, 'ws:unauthorized');
    }
    const closeCode = await closedPromise;
    assert.equal(closeCode, 1008);
  });

  await t.test('6. Rate limiting closes flood sockets cleanly with 1008', async () => {
    const floodWs = await openWs(wsUrl);
    const closedPromise = new Promise<number>((resolve) => {
      floodWs.once('close', (code) => resolve(code));
    });
    for (let i = 0; i < 45; i++) {
      if (floodWs.readyState === WebSocket.OPEN) {
        floodWs.send(JSON.stringify({ type: 'ping' }));
      }
    }
    const code = await closedPromise;
    assert.equal(code, 1008);
  });
});
