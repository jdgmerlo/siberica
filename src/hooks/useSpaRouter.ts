import { useCallback, useEffect, useState } from 'react';

export type RouteMatch =
  | { kind: 'portal' }
  | { kind: 'saas' }
  | { kind: 'comer' }
  | { kind: 'legal'; doc: 'privacy' | 'terms' }
  | { kind: 'qr'; qrToken: string }
  | { kind: 'waitlist'; slug: string }
  | { kind: 'reserve'; slug: string }
  | { kind: 'store'; slug: string }
  | { kind: 'waiter'; tenantId: number | null }
  | { kind: 'kitchen'; tenantId: number | null }
  | { kind: 'admin'; tenantId: number | null }
  | { kind: 'pulso'; tenantId: number | null }
  | { kind: 'owner' };

export function matchRoute(pathname: string, search: string): RouteMatch {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const qrQuery = params.get('qr');
  const recQuery = params.get('rec');
  const tenantParam = Number(params.get('tenantId'));
  const tenantId = Number.isInteger(tenantParam) && tenantParam > 0 ? tenantParam : null;

  if (qrQuery) {
    return { kind: 'qr', qrToken: qrQuery };
  }
  if ((clean === '/' || clean === '') && recQuery) {
    return { kind: 'comer' };
  }
  if (clean === '/privacidad' || clean === '/politica-de-privacidad') {
    return { kind: 'legal', doc: 'privacy' };
  }
  if (clean === '/terminos' || clean === '/terminos-y-condiciones') {
    return { kind: 'legal', doc: 'terms' };
  }
  if (clean === '/saas' || clean === '/planes' || clean === '/registro') {
    return { kind: 'saas' };
  }
  if (
    clean === '/go' ||
    clean.startsWith('/go/') ||
    clean === '/comer' ||
    clean.startsWith('/comer/') ||
    clean === '/quiero-comer' ||
    clean.startsWith('/quiero-comer/')
  ) {
    return { kind: 'comer' };
  }
  if (clean === '/qr') {
    return { kind: 'qr', qrToken: '' };
  }
  if (clean.startsWith('/qr/')) {
    return { kind: 'qr', qrToken: decodeURIComponent(clean.slice('/qr/'.length)) };
  }
  if (clean.startsWith('/espera/')) {
    return { kind: 'waitlist', slug: decodeURIComponent(clean.slice('/espera/'.length)) };
  }
  if (clean.startsWith('/reservar/')) {
    return { kind: 'reserve', slug: decodeURIComponent(clean.slice('/reservar/'.length)) };
  }
  if (clean.startsWith('/pedir/')) {
    return { kind: 'store', slug: decodeURIComponent(clean.slice('/pedir/'.length)) };
  }
  if (clean === '/waiter') return { kind: 'waiter', tenantId };
  if (clean === '/kitchen') return { kind: 'kitchen', tenantId };
  if (clean === '/admin') return { kind: 'admin', tenantId };
  if (clean === '/pulso' || clean === '/gerencia') return { kind: 'pulso', tenantId };
  if (clean === '/owner') return { kind: 'owner' };
  return { kind: 'portal' };
}

export function useSpaRouter() {
  const [route, setRoute] = useState<RouteMatch>(() =>
    matchRoute(window.location.pathname, window.location.search),
  );

  useEffect(() => {
    const onPopState = () => {
      setRoute(matchRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((targetUrl: string) => {
    window.history.pushState({}, '', targetUrl);
    const parsed = new URL(targetUrl, window.location.origin);
    setRoute(matchRoute(parsed.pathname, parsed.search));
  }, []);

  return { route, setRoute, navigate };
}
