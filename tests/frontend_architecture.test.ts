import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { matchRoute } from '../src/hooks/useSpaRouter.ts';
import {
  ApiClientError,
  apiRequest,
  buildApiHeaders,
  type ApiRequestOptions,
  type ApiRequester,
} from '../src/services/apiClient.ts';
import { createAuthService } from '../src/services/authService.ts';
import { createDiscoveryService } from '../src/services/discoveryService.ts';

describe('Frontend Clean Architecture, Router & DIP Services', () => {
  test('matchRoute resolves all SPA routes cleanly without touching window', () => {
    assert.deepEqual(matchRoute('/', ''), { kind: 'portal' });
    assert.deepEqual(matchRoute('/ruta-inexistente', ''), { kind: 'portal' });
    assert.deepEqual(matchRoute('/saas', ''), { kind: 'saas' });
    assert.deepEqual(matchRoute('/planes/', ''), { kind: 'saas' });
    assert.deepEqual(matchRoute('/registro', ''), { kind: 'saas' });

    assert.deepEqual(matchRoute('/go', ''), { kind: 'comer' });
    assert.deepEqual(matchRoute('/go/palermo', ''), { kind: 'comer' });
    assert.deepEqual(matchRoute('/comer', ''), { kind: 'comer' });
    assert.deepEqual(matchRoute('/comer/guemes', ''), { kind: 'comer' });
    assert.deepEqual(matchRoute('/quiero-comer', ''), { kind: 'comer' });
    assert.deepEqual(matchRoute('/quiero-comer/nueva-cordoba', ''), { kind: 'comer' });

    assert.deepEqual(matchRoute('/qr', ''), { kind: 'qr', qrToken: '' });
    assert.deepEqual(matchRoute('/qr/tbl%2001', ''), { kind: 'qr', qrToken: 'tbl 01' });
    assert.deepEqual(matchRoute('/', '?qr=mesa-99'), { kind: 'qr', qrToken: 'mesa-99' });

    assert.deepEqual(matchRoute('/espera/bistro-sur', ''), {
      kind: 'waitlist',
      slug: 'bistro-sur',
    });
    assert.deepEqual(matchRoute('/reservar/bistro-sur', ''), {
      kind: 'reserve',
      slug: 'bistro-sur',
    });
    assert.deepEqual(matchRoute('/pedir/bistro-sur', ''), {
      kind: 'store',
      slug: 'bistro-sur',
    });

    assert.deepEqual(matchRoute('/waiter', '?tenantId=14'), { kind: 'waiter', tenantId: 14 });
    assert.deepEqual(matchRoute('/kitchen', ''), { kind: 'kitchen', tenantId: null });
    assert.deepEqual(matchRoute('/admin', '?tenantId=9'), { kind: 'admin', tenantId: 9 });
    assert.deepEqual(matchRoute('/owner', ''), { kind: 'owner' });
  });

  test('buildApiHeaders adds security headers, auth bearer, tenant scope and JSON content type', () => {
    const headers = buildApiHeaders({
      token: 'jwt-abc',
      tenantId: 42,
      body: { ok: true },
    });
    assert.equal(headers['X-Requested-With'], 'SIBERICA');
    assert.equal(headers.Authorization, 'Bearer jwt-abc');
    assert.equal(headers['X-Tenant-Id'], '42');
    assert.equal(headers['Content-Type'], 'application/json');

    const formData = new FormData();
    const multipartHeaders = buildApiHeaders({ body: formData });
    assert.equal(multipartHeaders['X-Requested-With'], 'SIBERICA');
    assert.equal(multipartHeaders['Content-Type'], undefined);
  });

  test('apiRequest returns typed JSON and throws structured ApiClientError on HTTP error', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const hdrs = (init?.headers || {}) as Record<string, string>;
        assert.equal(hdrs['X-Requested-With'], 'SIBERICA');

        if (url === '/api/ok') {
          return new Response(JSON.stringify({ status: 'healthy', count: 3 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            error: 'Permiso insuficiente',
            code: 'FORBIDDEN_PERMISSION',
            requiredPermission: 'manageCatalog',
          }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }) as typeof fetch;

      const okPayload = await apiRequest<{ status: string; count: number }>('/api/ok');
      assert.deepEqual(okPayload, { status: 'healthy', count: 3 });

      await assert.rejects(
        () => apiRequest('/api/denied', { method: 'POST', body: { test: 1 } }),
        (err: unknown) => {
          assert.ok(err instanceof ApiClientError);
          assert.equal(err.status, 403);
          assert.equal(err.message, 'Permiso insuficiente');
          assert.equal(err.code, 'FORBIDDEN_PERMISSION');
          assert.equal(err.requiredPermission, 'manageCatalog');
          return true;
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test('createAuthService delegates purely to injected ApiRequester port', async () => {
    const calls: Array<{ path: string; options?: ApiRequestOptions }> = [];
    const fakeRequester: ApiRequester = async <T>(path: string, options?: ApiRequestOptions) => {
      calls.push({ path, options });
      if (path === '/api/auth/me') {
        throw new Error('Unauthorized');
      }
      if (path === '/api/public/saas-info') {
        return { systemVersion: '2.4.0' } as T;
      }
      if (path === '/api/auth/login') {
        return {
          token: 'tk-1',
          user: { uid: 'u1', email: 'admin@bar.ar', displayName: 'Admin' },
          memberships: [],
        } as T;
      }
      return {} as T;
    };

    const authService = createAuthService(fakeRequester);
    const info = await authService.fetchSaasPublicInfo();
    assert.deepEqual(info, { systemVersion: '2.4.0' });

    const session = await authService.fetchCurrentSession();
    assert.equal(session, null);

    const loginRes = await authService.login('admin@bar.ar', 'pass123');
    assert.equal(loginRes.token, 'tk-1');

    await authService.logout();
    assert.deepEqual(
      calls.map((c) => c.path),
      ['/api/public/saas-info', '/api/auth/me', '/api/auth/login', '/api/auth/logout'],
    );
  });

  test('createDiscoveryService builds filters and executes authenticated SIBERICA Go ports cleanly', async () => {
    const calls: Array<{ path: string; options?: ApiRequestOptions }> = [];
    const fakeRequester: ApiRequester = async <T>(path: string, options?: ApiRequestOptions) => {
      calls.push({ path, options });
      if (path.startsWith('/api/diner/go/venues?')) {
        return { venues: [{ branchId: 5, restaurantName: 'Parrilla Sur' }] } as T;
      }
      if (path.startsWith('/api/diner/go/venues/')) {
        if (path.endsWith('/quick-book')) {
          return { reservation: { tableCode: 'M-04', reservedFor: '2026-12-06T21:00:00.000Z' } } as T;
        }
        return { tenant: { slug: 'parrilla-sur' } } as T;
      }
      return {} as T;
    };

    const discoveryService = createDiscoveryService(fakeRequester);
    const venues = await discoveryService.listVenues({
      lat: -31.42,
      lng: -64.18,
      radiusKm: 3,
      geoOnly: true,
      onlyOffers: true,
      onlyAvailableTables: true,
      q: 'asado',
      cuisine: 'Parrilla',
    });
    assert.equal(venues.length, 1);
    assert.equal(venues[0]?.branchId, 5);
    assert.equal(calls[0]!.options?.credentials, 'same-origin');
    assert.match(calls[0]!.path, /lat=-31\.42/);
    assert.match(calls[0]!.path, /radiusKm=3/);
    assert.match(calls[0]!.path, /geoOnly=1/);
    assert.match(calls[0]!.path, /onlyOffers=1/);
    assert.match(calls[0]!.path, /onlyAvailableTables=1/);
    assert.match(calls[0]!.path, /q=asado/);
    assert.match(calls[0]!.path, /cuisine=Parrilla/);

    await discoveryService.getVenueDetail('parrilla-sur', 5);
    assert.equal(calls[1]!.path, '/api/diner/go/venues/parrilla-sur?branchId=5');
    assert.equal(calls[1]!.options?.credentials, 'same-origin');

    const booked = await discoveryService.createQuickBooking('parrilla-sur', {
      branchId: 5,
      customerName: 'Sofía',
      customerPhone: '3515550000',
      partySize: 2,
      reservedFor: '2026-12-06T21:00:00.000Z',
      notes: 'Flash Happy Hour',
    });
    assert.equal(booked.reservation?.tableCode, 'M-04');
    assert.equal(calls[2]!.path, '/api/diner/go/venues/parrilla-sur/quick-book');
    assert.equal(calls[2]!.options?.method, 'POST');
    assert.equal(calls[2]!.options?.credentials, 'same-origin');
  });
});
