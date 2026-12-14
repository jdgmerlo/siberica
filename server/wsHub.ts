import type http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { WsHubAuthPort } from './ports/index.ts';

interface SocketClientMeta {
  ws: WebSocket;
  rooms: Set<string>;
  isAlive: boolean;
  expiresAtMs?: number;
  failedStaffAuthAttempts?: number;
}

const socketClients = new Set<SocketClientMeta>();

function isSocketSessionExpired(client: SocketClientMeta): boolean {
  if (typeof client.expiresAtMs === 'number' && Date.now() > client.expiresAtMs) {
    try {
      client.ws.close(1008, 'Sesión expirada.');
    } catch {
      // Ignore close errors
    }
    socketClients.delete(client);
    return true;
  }
  return false;
}

export function broadcastToRoom(room: string, event: string, payload: unknown): void {
  const message = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  let publicMenuMessage: string | null = null;
  let publicMenuRoom: string | null = null;
  if (event === 'menu:updated' && room.startsWith('tenant:')) {
    const tenantPart = room.slice('tenant:'.length);
    if (tenantPart) {
      publicMenuRoom = `tenant_menu:${tenantPart}`;
      publicMenuMessage = JSON.stringify({
        event: 'menu:updated',
        payload: { reason: 'menu_refresh' },
        timestamp: new Date().toISOString(),
      });
    }
  }
  for (const client of socketClients) {
    if (isSocketSessionExpired(client)) continue;
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.rooms.has(room)) {
      try {
        client.ws.send(message);
      } catch {
        // Ignore transient write errors on closing sockets
      }
    } else if (publicMenuRoom && publicMenuMessage && client.rooms.has(publicMenuRoom)) {
      try {
        client.ws.send(publicMenuMessage);
      } catch {
        // Ignore transient write errors on closing sockets
      }
    }
  }
}

export function broadcastPlanUpdated(plan: unknown): void {
  const message = JSON.stringify({
    event: 'plan:updated',
    payload: plan,
    timestamp: new Date().toISOString(),
  });
  for (const client of socketClients) {
    if (isSocketSessionExpired(client)) continue;
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    const isInterested =
      client.rooms.has('platform:global') ||
      client.rooms.has('public:plans') ||
      Array.from(client.rooms).some((r) => r.startsWith('tenant:'));
    if (isInterested) {
      try {
        client.ws.send(message);
      } catch {
        // Ignore transient write errors on closing sockets
      }
    }
  }
}

export function broadcastSystemVersionUpdated(payload: {
  systemVersion: string;
  systemVersionNotes: string;
  systemVersionUpdatedAt: string;
}): void {
  const message = JSON.stringify({
    event: 'saas:version_updated',
    payload,
    timestamp: new Date().toISOString(),
  });
  for (const client of socketClients) {
    if (isSocketSessionExpired(client)) continue;
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    const isInterested =
      client.rooms.has('platform:global') ||
      Array.from(client.rooms).some((r) => r.startsWith('tenant:'));
    if (isInterested) {
      try {
        client.ws.send(message);
      } catch {
        // Ignore transient write errors on closing sockets
      }
    }
  }
}

export function attachWebSocketServer(
  server: http.Server,
  authPort: WsHubAuthPort,
): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
    verifyClient: (info, done) => {
      const originHeader =
        info.origin ||
        (typeof info.req.headers.origin === 'string' ? info.req.headers.origin : undefined);
      const forwardedHost =
        (typeof info.req.headers['x-forwarded-host'] === 'string' &&
          info.req.headers['x-forwarded-host']) ||
        info.req.headers.host;
      if (originHeader && !authPort.isTrustedOrigin(originHeader, forwardedHost)) {
        done(false, 403, 'Origen WebSocket no autorizado');
        return;
      }
      done(true);
    },
  });

  wss.on('error', (err) => {
    console.warn('[SIBERICA WS Server] Error no fatal en servidor WebSocket:', err.message);
  });

  const wsHeartbeatTimer = setInterval(() => {
    for (const client of socketClients) {
      if (isSocketSessionExpired(client)) continue;
      if (!client.isAlive) {
        socketClients.delete(client);
        try {
          client.ws.terminate();
        } catch {
          // Ignore terminate error
        }
        continue;
      }
      client.isAlive = false;
      if (client.ws.readyState === WebSocket.OPEN) {
        try {
          client.ws.ping();
        } catch {
          // Ignore ping error
        }
      }
    }
  }, 25_000);
  wsHeartbeatTimer.unref();

  wss.on('close', () => {
    clearInterval(wsHeartbeatTimer);
  });

  wss.on('connection', (ws) => {
    if (socketClients.size >= 2000) {
      ws.close(1013, 'Servidor WebSocket saturado.');
      return;
    }
    const meta: SocketClientMeta = {
      ws,
      rooms: new Set(),
      isAlive: true,
      failedStaffAuthAttempts: 0,
    };
    socketClients.add(meta);
    let msgWindowStart = Date.now();
    let msgWindowCount = 0;

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('error', () => {
      socketClients.delete(meta);
    });

    ws.on('message', async (raw) => {
      if (isSocketSessionExpired(meta)) return;
      meta.isAlive = true;
      const nowMs = Date.now();
      if (nowMs - msgWindowStart > 10_000) {
        msgWindowStart = nowMs;
        msgWindowCount = 1;
      } else {
        msgWindowCount += 1;
        if (msgWindowCount > 40) {
          ws.close(1008, 'Límite de mensajes en tiempo real excedido.');
          return;
        }
      }
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          qrSessionId?: string;
          trackingToken?: string;
          tenantId?: number;
          scope?: 'owner' | 'tenant';
        };

        if (msg.type === 'ping') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ws:pong' }));
          }
          return;
        }

        if (
          msg.type === 'subscribe_table' &&
          typeof msg.qrSessionId === 'string' &&
          msg.qrSessionId.length > 0 &&
          msg.qrSessionId.length <= 128
        ) {
          const session = await authPort.getQRSessionById(msg.qrSessionId);
          if (session) {
            meta.rooms.clear();
            meta.expiresAtMs = undefined;
            meta.rooms.add(`table:${session.id}`);
            meta.rooms.add(`tenant_menu:${session.tenantId}`);
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ event: 'ws:ready', room: `table:${session.id}` }));
            }
          } else if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ws:unauthorized' }));
          }
          return;
        }

        if (msg.type === 'subscribe_public_plans') {
          meta.rooms.clear();
          meta.expiresAtMs = undefined;
          meta.rooms.add('public:plans');
          ws.send(JSON.stringify({ event: 'ws:ready', room: 'public:plans' }));
          return;
        }

        if (msg.type === 'subscribe_staff') {
          meta.rooms.clear();
          meta.expiresAtMs = undefined;
          if (msg.scope === 'owner' && typeof msg.token === 'string' && msg.token.length <= 2048) {
            const decodedOwner = authPort.verifySessionToken(msg.token, 'owner');
            const isRevoked =
              decodedOwner &&
              decodedOwner.jti &&
              typeof decodedOwner.iat === 'number' &&
              authPort.isSessionTokenRevoked
                ? await authPort.isSessionTokenRevoked({
                    email: decodedOwner.email,
                    scope: 'owner',
                    jti: decodedOwner.jti,
                    iat: decodedOwner.iat,
                  })
                : false;
            if (
              decodedOwner &&
              !isRevoked &&
              (await authPort.isGlobalOwnerActive(decodedOwner.email))
            ) {
              meta.rooms.add('platform:global');
              meta.expiresAtMs = decodedOwner.exp;
            }
          } else if (
            msg.tenantId &&
            typeof msg.token === 'string' &&
            msg.token.length <= 2048
          ) {
            const decoded = authPort.verifySessionToken(msg.token, 'staff');
            const isRevoked =
              decoded &&
              decoded.jti &&
              typeof decoded.iat === 'number' &&
              authPort.isSessionTokenRevoked
                ? await authPort.isSessionTokenRevoked({
                    email: decoded.email,
                    scope: 'staff',
                    jti: decoded.jti,
                    iat: decoded.iat,
                  })
                : false;
            if (decoded && !isRevoked) {
              const membership = await authPort.getUserMembershipForTenant(
                decoded.email,
                Number(msg.tenantId),
                ['waiter', 'kitchen', 'restaurant_admin'],
              );
              if (membership) {
                meta.rooms.add(`tenant:${membership.tenantId}`);
                meta.expiresAtMs = decoded.exp;
              }
            }
          }

          if (meta.rooms.size > 0) {
            meta.failedStaffAuthAttempts = 0;
            ws.send(JSON.stringify({ event: 'ws:ready', rooms: Array.from(meta.rooms) }));
          } else if (ws.readyState === WebSocket.OPEN) {
            meta.failedStaffAuthAttempts = (meta.failedStaffAuthAttempts || 0) + 1;
            ws.send(JSON.stringify({ event: 'ws:unauthorized' }));
            if (meta.failedStaffAuthAttempts >= 5) {
              socketClients.delete(meta);
              ws.close(1008, 'Demasiados intentos de autenticación inválidos.');
            }
          }
        }
      } catch {
        // Ignore malformed WS frames
      }
    });

    ws.on('close', () => {
      socketClients.delete(meta);
    });
  });

  return wss;
}
