import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initPwaUpdates } from './lib/pwaUpdates.ts';

const pathname = window.location.pathname;
const params = new URLSearchParams(window.location.search);
const isQrRoute = pathname === '/qr' || pathname.startsWith('/qr/') || params.has('qr');

const manifestHrefByRoute = (): string => {
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return '/manifest-admin.webmanifest';
  if (pathname === '/waiter' || pathname.startsWith('/waiter/')) return '/manifest-waiter.webmanifest';
  if (pathname === '/kitchen' || pathname.startsWith('/kitchen/')) return '/manifest-kitchen.webmanifest';
  if (pathname === '/owner' || pathname.startsWith('/owner/')) return '/manifest-owner.webmanifest';
  if (
    pathname === '/pulso' ||
    pathname.startsWith('/pulso/') ||
    pathname === '/gerencia' ||
    pathname.startsWith('/gerencia/')
  ) {
    return '/manifest-pulso.webmanifest';
  }
  return '/manifest.webmanifest';
};

const existingManifest = document.querySelector('link[rel="manifest"]');
if (isQrRoute) {
  if (existingManifest) {
    existingManifest.remove();
  }
} else {
  const targetHref = manifestHrefByRoute();
  if (existingManifest) {
    existingManifest.setAttribute('href', targetHref);
  } else {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = targetHref;
    document.head.appendChild(link);
  }
  initPwaUpdates();
}

// Tier 1 Google Maps Platform quota & auth failure listener (before React render)
(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(<App />);
