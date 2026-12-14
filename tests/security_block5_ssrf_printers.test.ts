import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';
import type express from 'express';
import { TcpEscPosPrinterAdapter } from '../server/adapters/escPosPrinterAdapter.ts';
import { listLocalOllamaModels } from '../server/ai.ts';
import { resolveSafePublicBaseUrl } from '../server/httpContext.ts';
import {
  assertSafePrinterTcpTarget,
  isBlockedNetworkIp,
  validateLocalAiBaseUrl,
  validatePrinterTcpHost,
  validateSafeAppOriginUrl,
  validateSafeHttpsUrl,
} from '../src/db/repositories/shared.ts';

test('Bloque 5.1: Bloqueo SSRF contra trailing dot, CGNAT, servicios Docker y puertos internos', () => {
  // Trailing dot bypass previously evaded .internal / localhost / net.isIP checks
  assert.equal(isBlockedNetworkIp('169.254.169.254.', { allowLoopback: true, allowUla: true }), true);
  assert.equal(isBlockedNetworkIp('100.64.0.1', { allowLoopback: true, allowUla: true }), true);
  assert.equal(isBlockedNetworkIp('100.127.255.254', { allowLoopback: true, allowUla: true }), true);

  assert.throws(() => validateLocalAiBaseUrl('http://metadata.google.internal./computeMetadata/v1'), /bloqueada|seguridad/i);
  assert.throws(() => validateLocalAiBaseUrl('http://169.254.169.254./latest/meta-data'), /bloqueada|seguridad/i);
  assert.throws(() => validateLocalAiBaseUrl('http://postgres:5432'), /bloqueada|seguridad/i);
  assert.throws(() => validateLocalAiBaseUrl('http://redis:6379'), /bloqueada|seguridad/i);
  assert.throws(() => validateLocalAiBaseUrl('http://host.docker.internal:11434'), /bloqueada|seguridad/i);
  assert.throws(() => validateLocalAiBaseUrl('http://127.0.0.1:6379'), /bloqueada|seguridad|puerto/i);

  // Legitimate local / LAN Ollama remains valid
  assert.equal(validateLocalAiBaseUrl('http://127.0.0.1:11434/'), 'http://127.0.0.1:11434');
  assert.equal(validateLocalAiBaseUrl('http://192.168.10.25:11434/'), 'http://192.168.10.25:11434');

  // Printers must block internal Docker services, localhost., CGNAT and trailing-dot metadata
  assert.throws(() => validatePrinterTcpHost('localhost.'), /bloqueada|inválida/i);
  assert.throws(() => validatePrinterTcpHost('metadata.google.internal.'), /bloqueada|inválida/i);
  assert.throws(() => validatePrinterTcpHost('postgres'), /bloqueada|inválida/i);
  assert.throws(() => validatePrinterTcpHost('redis'), /bloqueada|inválida/i);
  assert.throws(() => validatePrinterTcpHost('100.64.1.10'), /bloqueada|inválida/i);
  assert.equal(validatePrinterTcpHost('192.168.1.50'), '192.168.1.50');
});

test('Bloque 5.2: Adaptador ESC/POS valida target directamente y rechaza loopback/metadata/DNS-rebinding', async () => {
  const adapter = new TcpEscPosPrinterAdapter();
  await assert.rejects(
    () => adapter.sendRawTicketTcp('127.0.0.1', 9100, Buffer.from('TEST')),
    /bloqueada|inválida|seguridad/i,
  );
  await assert.rejects(
    () => adapter.sendRawTicketTcp('169.254.169.254', 80, Buffer.from('GET /')),
    /bloqueada|inválida|seguridad/i,
  );
  await assert.rejects(
    () => adapter.sendRawTicketTcp('postgres', 5432, Buffer.from('TEST')),
    /bloqueada|inválida|seguridad/i,
  );

  // If raw IP LAN is passed to assertSafePrinterTcpTarget, it returns the canonical IP literal
  const resolvedIp = await assertSafePrinterTcpTarget('192.168.1.88');
  assert.equal(net.isIP(resolvedIp) !== 0, true);
  assert.equal(resolvedIp, '192.168.1.88');
});

test('Bloque 5.3: Local AI fetch rechaza redirecciones HTTP 302 (SSRF redirect bypass)', async () => {
  let metadataTargetHit = false;
  const targetServer = http.createServer((_req, res) => {
    metadataTargetHit = true;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ models: [{ name: 'leaked-secret' }] }));
  });
  await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
  const targetAddr = targetServer.address() as { port: number };

  const redirectorServer = http.createServer((_req, res) => {
    res.writeHead(302, {
      Location: `http://127.0.0.1:${targetAddr.port}/api/tags`,
    });
    res.end();
  });
  await new Promise<void>((resolve) => redirectorServer.listen(0, '127.0.0.1', resolve));
  const redirectAddr = redirectorServer.address() as { port: number };

  try {
    await assert.rejects(
      () => listLocalOllamaModels(`http://127.0.0.1:${redirectAddr.port}`),
      /conectar|redirect|redirec/i,
    );
    assert.equal(metadataTargetHit, false);
  } finally {
    await new Promise<void>((resolve) => redirectorServer.close(() => resolve()));
    await new Promise<void>((resolve) => targetServer.close(() => resolve()));
  }
});

test('Bloque 5.4: Validación estricta de Host/origen público y bloqueo de open redirects y credenciales en URL', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAppUrl = process.env.APP_URL;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.APP_URL;

    const fakeReq = {
      protocol: 'https',
      get(header: string) {
        if (header.toLowerCase() === 'host') return 'attacker-phishing.run.app';
        return '';
      },
    } as unknown as express.Request;

    const resolved = resolveSafePublicBaseUrl(fakeReq);
    assert.equal(resolved.includes('attacker-phishing.run.app'), false);

    assert.throws(
      () => validateSafeAppOriginUrl('https://evil-phishing.example.com'),
      /origen|autorizada|seguridad|inválid/i,
    );
    assert.throws(
      () => validateSafeAppOriginUrl('javascript:alert(1)'),
      /origen|protocolo|inválid|seguridad/i,
    );
    assert.throws(
      () => validateSafeHttpsUrl('https://user:pass@mpago.la/checkout', 'Link MP'),
      /credenciales|seguridad/i,
    );
  } finally {
    if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
    else delete process.env.NODE_ENV;
    if (prevAppUrl !== undefined) process.env.APP_URL = prevAppUrl;
    else delete process.env.APP_URL;
  }
});
