import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type express from 'express';
import { securityAndCorsMiddleware } from '../server/httpContext.ts';

function invokeSecurityMiddleware(nodeEnv: string) {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  const headers: Record<string, string> = {};
  const fakeReq = {
    method: 'GET',
    path: '/',
    headers: {},
  } as unknown as express.Request;
  const fakeRes = {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = String(value);
    },
    status() {
      return fakeRes;
    },
    json() {
      return fakeRes;
    },
    end() {
      return fakeRes;
    },
  } as unknown as express.Response;
  let nextCalled = false;
  try {
    securityAndCorsMiddleware(fakeReq, fakeRes, () => {
      nextCalled = true;
    });
  } finally {
    if (prevEnv !== undefined) process.env.NODE_ENV = prevEnv;
    else delete process.env.NODE_ENV;
  }
  return { headers, nextCalled };
}

test('Bloque 6.1: CSP estricta y cabeceras HTTP de seguridad en producción', () => {
  const { headers, nextCalled } = invokeSecurityMiddleware('production');
  assert.equal(nextCalled, true);

  const csp = headers['content-security-policy'] || '';
  assert.match(csp, /\bdefault-src\s+'self'/i);
  const scriptSrcDirective = csp.match(/\bscript-src\s+([^;]+)/i)?.[1] || '';
  assert.match(scriptSrcDirective, /'self'/i);
  assert.doesNotMatch(scriptSrcDirective, /unsafe-inline|unsafe-eval/i);
  assert.match(csp, /\bstyle-src\s+'self'/i);
  assert.match(csp, /\bimg-src\s+'self'/i);
  assert.match(csp, /\bfont-src\s+'self'/i);
  assert.match(csp, /\bconnect-src\s+'self'/i);
  assert.match(csp, /\bobject-src\s+'none'/i);
  assert.match(csp, /\bbase-uri\s+'self'/i);
  assert.match(csp, /\bform-action\s+'self'/i);
  assert.match(csp, /\bframe-ancestors\s+'self'/i);

  assert.equal(headers['x-frame-options'], 'SAMEORIGIN');
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.ok(headers['strict-transport-security']?.includes('max-age=31536000'));
  assert.equal(headers['cross-origin-resource-policy'], 'same-site');
});

test('Bloque 6.2: Dockerfile ejecuta sin privilegios root y define HEALTHCHECK', () => {
  const dockerfilePath = path.resolve(process.cwd(), 'Dockerfile');
  const content = fs.readFileSync(dockerfilePath, 'utf-8');

  assert.match(content, /^USER\s+(?!root\b)[a-z0-9_-]+/im);
  assert.match(content, /^HEALTHCHECK\s+/im);
});

test('Bloque 6.3: docker-compose.yml exige ENCRYPTION_KEY, protege Redis y endurece privilegios', () => {
  const composePath = path.resolve(process.cwd(), 'docker-compose.yml');
  const content = fs.readFileSync(composePath, 'utf-8');

  assert.match(content, /ENCRYPTION_KEY:\s*\$\{ENCRYPTION_KEY:\?/);
  assert.match(content, /SESSION_SECRET:\s*\$\{SESSION_SECRET:\?/);
  assert.match(content, /--requirepass/);
  assert.match(content, /REDIS_PASSWORD:\s*\$\{REDIS_PASSWORD:\?/);
  assert.match(content, /no-new-privileges:true/);
  assert.match(content, /cap_drop:\s*\n\s*-\s*ALL/);
  assert.match(content, /networks:\s*\n[\s\S]*internal:\s*true/);
});
