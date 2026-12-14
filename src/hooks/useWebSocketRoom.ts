import { useEffect, useRef } from 'react';

interface UseWebSocketRoomOptions {
  mode: 'table' | 'staff' | 'public_plans';
  qrSessionId?: string | null;
  authToken?: string | null;
  tenantId?: number | null;
  scope?: 'owner' | 'tenant';
  onEvent: (event: string, payload: unknown) => void;
}

export function useWebSocketRoom({
  mode,
  qrSessionId,
  authToken,
  tenantId,
  scope = 'tenant',
  onEvent,
}: UseWebSocketRoomOptions): void {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (mode === 'table' && !qrSessionId) return;
    if (mode === 'staff' && scope === 'tenant' && (!tenantId || !authToken)) return;
    if (mode === 'staff' && scope === 'owner' && !authToken) return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let reconnectAttempt = 0;
    let hasReadyOnce = false;
    let awaitingPong = false;

    const clearTimers = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== null) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const delay = Math.min(20_000, 2500 * Math.pow(1.6, reconnectAttempt)) + Math.round(Math.random() * 600);
      reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const sendSubscribe = (socket: WebSocket) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (mode === 'table' && qrSessionId) {
        socket.send(JSON.stringify({ type: 'subscribe_table', qrSessionId }));
      } else if (mode === 'public_plans') {
        socket.send(JSON.stringify({ type: 'subscribe_public_plans' }));
      } else if (mode === 'staff') {
        socket.send(
          JSON.stringify({
            type: 'subscribe_staff',
            token: authToken || undefined,
            tenantId: tenantId || undefined,
            scope,
          }),
        );
      }
    };

    const connect = () => {
      if (disposed) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        scheduleReconnect();
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let socket: WebSocket;
      try {
        socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      } catch {
        scheduleReconnect();
        return;
      }
      ws = socket;
      awaitingPong = false;

      socket.onopen = () => {
        if (disposed) {
          try {
            socket.close(1000, 'cleanup');
          } catch {
            // Ignore close error
          }
          return;
        }
        reconnectAttempt = 0;
        awaitingPong = false;
        sendSubscribe(socket);

        if (pingTimer !== null) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (socket.readyState !== WebSocket.OPEN) return;
          if (awaitingPong) {
            awaitingPong = false;
            try {
              socket.close(4000, 'heartbeat_timeout');
            } catch {
              // Ignore close error
            }
            return;
          }
          awaitingPong = true;
          try {
            socket.send(JSON.stringify({ type: 'ping' }));
          } catch {
            awaitingPong = false;
          }
        }, 20_000);
      };

      socket.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data as string) as {
            event?: string;
            payload?: unknown;
            room?: string;
            rooms?: string[];
          };
          if (parsed.event === 'ws:pong') {
            awaitingPong = false;
            return;
          }
          if (parsed.event === 'ws:ready') {
            awaitingPong = false;
            const reconnected = hasReadyOnce;
            hasReadyOnce = true;
            onEventRef.current('ws:ready', {
              room: parsed.room,
              rooms: parsed.rooms,
              reconnected,
            });
            return;
          }
          if (parsed.event === 'ws:unauthorized') {
            disposed = true;
            clearTimers();
            try {
              socket.close(1000, 'unauthorized');
            } catch {
              // Ignore
            }
            return;
          }
          if (parsed.event) {
            onEventRef.current(parsed.event, parsed.payload);
          }
        } catch {
          // Ignore invalid payloads
        }
      };

      socket.onerror = () => {
        // Handled cleanly by onclose reconnect without throwing uncaught socket errors
      };

      socket.onclose = () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        awaitingPong = false;
        if (ws === socket) ws = null;
        if (!disposed) {
          scheduleReconnect();
        }
      };
    };

    const handleVisibilityOrOnline = () => {
      if (disposed) return;
      const isVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (!isVisible) return;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        reconnectAttempt = 0;
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        connect();
      } else if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // Ignore probe failure
        }
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleVisibilityOrOnline);
    }

    connect();

    return () => {
      disposed = true;
      clearTimers();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleVisibilityOrOnline);
      }
      if (ws) {
        const closing = ws;
        ws = null;
        closing.onerror = null;
        closing.onclose = null;
        closing.onmessage = null;
        // Avoid browser console warning "WebSocket is closed before the connection is established"
        if (closing.readyState === WebSocket.OPEN) {
          try {
            closing.close(1000, 'unmount');
          } catch {
            // Ignore
          }
        }
      }
    };
  }, [mode, qrSessionId, authToken, tenantId, scope]);
}
