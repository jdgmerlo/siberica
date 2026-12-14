import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { InvoiceType } from '../src/types.ts';

const execFileAsync = promisify(execFile);

export type AfipEnvironment = 'homologacion' | 'produccion';

const AFIP_ENDPOINTS: Record<AfipEnvironment, { wsaa: string; wsfe: string }> = {
  homologacion: {
    wsaa: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms',
    wsfe: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx',
  },
  produccion: {
    wsaa: 'https://wsaa.afip.gov.ar/ws/services/LoginCms',
    wsfe: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx',
  },
};

export interface WsaaCredentials {
  token: string;
  sign: string;
  expiresAt: Date;
  refreshed: boolean;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractXmlTag(xml: string, tagName: string): string {
  const regex = new RegExp(`<(?:[a-z0-9_]+:)?${tagName}[^>]*>([\\s\\S]*?)</(?:[a-z0-9_]+:)?${tagName}>`, 'i');
  const match = xml.match(regex);
  return match ? decodeXmlEntities(match[1].trim()) : '';
}

function extractAllXmlTags(xml: string, tagName: string): string[] {
  const regex = new RegExp(`<(?:[a-z0-9_]+:)?${tagName}[^>]*>([\\s\\S]*?)</(?:[a-z0-9_]+:)?${tagName}>`, 'gi');
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    out.push(decodeXmlEntities(match[1].trim()));
  }
  return out;
}

export function normalizeCuitDigits(cuit: string): string {
  return String(cuit || '').replace(/\D/g, '');
}

export function validatePemPair(certPem: string, keyPem: string): void {
  const cert = certPem.trim();
  const key = keyPem.trim();
  if (!cert || !key) {
    throw new Error('Debés cargar tanto el certificado X.509 (.crt/.pem) como la clave privada (.key).');
  }
  if (cert.length > 32_768 || key.length > 32_768) {
    throw new Error('El certificado o clave privada excede el tamaño máximo permitido (32 KB).');
  }
  if (!cert.includes('BEGIN CERTIFICATE') || !cert.includes('END CERTIFICATE')) {
    throw new Error('El certificado ARCA/AFIP no tiene formato PEM válido (-----BEGIN CERTIFICATE-----).');
  }
  if (!/-----BEGIN ([A-Z0-9 ]+)?PRIVATE KEY-----/.test(key)) {
    throw new Error('La clave privada ARCA/AFIP no tiene formato PEM válido (-----BEGIN PRIVATE KEY-----).');
  }
}

function formatIsoOffsetAr(date: Date): string {
  // Format with -03:00 offset expected by AFIP WSAA
  const shifted = new Date(date.getTime() - 3 * 60 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}-03:00`;
}

function formatYyyymmdd(date: Date): string {
  const shifted = new Date(date.getTime() - 3 * 60 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}${pad(shifted.getUTCMonth() + 1)}${pad(shifted.getUTCDate())}`;
}

function formatAfipDateToIso(yyyymmdd: string): string {
  const clean = String(yyyymmdd || '').replace(/\D/g, '');
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  }
  return new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
}

async function signTraWithOpenSsl(traXml: string, certPem: string, keyPem: string): Promise<string> {
  validatePemPair(certPem, keyPem);
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'restia-afip-'));
  await fs.chmod(workDir, 0o700);
  const traPath = path.join(workDir, 'tra.xml');
  const certPath = path.join(workDir, 'cert.pem');
  const keyPath = path.join(workDir, 'key.pem');
  const cmsPath = path.join(workDir, 'tra.cms');

  try {
    await fs.writeFile(traPath, traXml, { encoding: 'utf8', mode: 0o600 });
    await fs.writeFile(certPath, certPem.trim() + '\n', { encoding: 'utf8', mode: 0o600 });
    await fs.writeFile(keyPath, keyPem.trim() + '\n', { encoding: 'utf8', mode: 0o600 });

    await execFileAsync(
      'openssl',
      [
        'cms',
        '-sign',
        '-in',
        traPath,
        '-signer',
        certPath,
        '-inkey',
        keyPath,
        '-nodetach',
        '-outform',
        'DER',
        '-out',
        cmsPath,
      ],
      { timeout: 10_000 },
    );

    const derBuffer = await fs.readFile(cmsPath);
    if (!derBuffer.length) {
      throw new Error('OpenSSL generó una firma CMS vacía.');
    }
    return derBuffer.toString('base64');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Error firmando TRA con OpenSSL para ARCA/AFIP: ${msg}`);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function obtainWsaaCredentials(params: {
  environment: AfipEnvironment;
  certPem: string;
  keyPem: string;
  cachedToken?: string;
  cachedSign?: string;
  cachedExpiresAt?: Date | null;
}): Promise<WsaaCredentials> {
  const now = new Date();
  if (
    params.cachedToken &&
    params.cachedSign &&
    params.cachedExpiresAt &&
    params.cachedExpiresAt.getTime() > now.getTime() + 10 * 60_000
  ) {
    return {
      token: params.cachedToken,
      sign: params.cachedSign,
      expiresAt: params.cachedExpiresAt,
      refreshed: false,
    };
  }

  const uniqueId = Math.floor(Date.now() / 1000) ^ crypto.randomInt(1000, 9999);
  const genTime = new Date(now.getTime() - 10 * 60_000);
  const expTime = new Date(now.getTime() + 12 * 60 * 60_000);
  const traXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<loginTicketRequest version="1.0">',
    '  <header>',
    `    <uniqueId>${uniqueId}</uniqueId>`,
    `    <generationTime>${formatIsoOffsetAr(genTime)}</generationTime>`,
    `    <expirationTime>${formatIsoOffsetAr(expTime)}</expirationTime>`,
    '  </header>',
    '  <service>wsfe</service>',
    '</loginTicketRequest>',
  ].join('\n');

  const cmsBase64 = await signTraWithOpenSsl(traXml, params.certPem, params.keyPem);
  const soapBody = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dv.tesis.afip.gov">',
    '  <soapenv:Header/>',
    '  <soapenv:Body>',
    '    <wsaa:loginCms>',
    `      <wsaa:in0>${cmsBase64}</wsaa:in0>`,
    '    </wsaa:loginCms>',
    '  </soapenv:Body>',
    '</soapenv:Envelope>',
  ].join('\n');

  const url = AFIP_ENDPOINTS[params.environment].wsaa;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: '""',
    },
    body: soapBody,
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });

  const respXml = await resp.text();
  if (!resp.ok) {
    const fault = extractXmlTag(respXml, 'faultstring') || respXml.slice(0, 300);
    throw new Error(`ARCA rechazó la autenticación fiscal (${resp.status}): ${fault}`);
  }

  const loginReturnXml = extractXmlTag(respXml, 'loginCmsReturn');
  if (!loginReturnXml) {
    const fault = extractXmlTag(respXml, 'faultstring');
    throw new Error(
      fault
        ? `Error de autenticación en ARCA: ${fault}`
        : 'ARCA devolvió una respuesta fiscal inválida al autenticar el certificado.',
    );
  }

  const token = extractXmlTag(loginReturnXml, 'token');
  const sign = extractXmlTag(loginReturnXml, 'sign');
  const expStr = extractXmlTag(loginReturnXml, 'expirationTime');
  const expiresAt = expStr ? new Date(expStr) : new Date(now.getTime() + 11 * 60 * 60_000);

  if (!token || !sign) {
    throw new Error('ARCA no devolvió credenciales válidas en el Ticket de Acceso fiscal.');
  }

  return {
    token,
    sign,
    expiresAt: Number.isNaN(expiresAt.getTime())
      ? new Date(now.getTime() + 11 * 60 * 60_000)
      : expiresAt,
    refreshed: true,
  };
}

async function callWsfeSoap(
  environment: AfipEnvironment,
  soapAction: string,
  soapXml: string,
): Promise<string> {
  const url = AFIP_ENDPOINTS[environment].wsfe;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: `"http://ar.gov.afip.dif.FEV1/${soapAction}"`,
    },
    body: soapXml,
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  const xml = await resp.text();
  if (!resp.ok) {
    const fault = extractXmlTag(xml, 'faultstring') || xml.slice(0, 300);
    throw new Error(`ARCA facturación electrónica error ${resp.status} (${soapAction}): ${fault}`);
  }
  return xml;
}

function extractAfipErrors(xml: string): string[] {
  const messages: string[] = [];
  for (const block of [...extractAllXmlTags(xml, 'Err'), ...extractAllXmlTags(xml, 'Obs')]) {
    const code = extractXmlTag(block, 'Code');
    const msg = extractXmlTag(block, 'Msg');
    if (msg) messages.push(code ? `[${code}] ${msg}` : msg);
  }
  return messages;
}

export async function testAfipConnection(params: {
  environment: AfipEnvironment;
  cuit: string;
  pointOfSale: string;
  certPem: string;
  keyPem: string;
  cachedToken?: string;
  cachedSign?: string;
  cachedExpiresAt?: Date | null;
}): Promise<{
  ok: boolean;
  environment: AfipEnvironment;
  wsfeDummy: { appServer: string; dbServer: string; authServer: string };
  wsaaAuthenticated: boolean;
  lastAuthorizedFacturaB: number | null;
  credentials?: WsaaCredentials;
  message: string;
}> {
  const dummyXml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">',
    '  <soapenv:Header/>',
    '  <soapenv:Body><ar:FEDummy/></soapenv:Body>',
    '</soapenv:Envelope>',
  ].join('\n');

  const dummyResp = await callWsfeSoap(params.environment, 'FEDummy', dummyXml);
  const wsfeDummy = {
    appServer: extractXmlTag(dummyResp, 'AppServer') || 'DESCONOCIDO',
    dbServer: extractXmlTag(dummyResp, 'DbServer') || 'DESCONOCIDO',
    authServer: extractXmlTag(dummyResp, 'AuthServer') || 'DESCONOCIDO',
  };

  if (!params.certPem.trim() || !params.keyPem.trim()) {
    return {
      ok: true,
      environment: params.environment,
      wsfeDummy,
      wsaaAuthenticated: false,
      lastAuthorizedFacturaB: null,
      message: `Servidores ARCA (${params.environment}) alcanzables (App:${wsfeDummy.appServer}/DB:${wsfeDummy.dbServer}/Auth:${wsfeDummy.authServer}). Subí tu certificado .crt y clave .key para autenticar la conexión fiscal.`,
    };
  }

  const cuitDigits = normalizeCuitDigits(params.cuit);
  if (cuitDigits.length !== 11) {
    throw new Error('Configurá un CUIT válido de 11 dígitos antes de autenticar contra ARCA/AFIP.');
  }

  const creds = await obtainWsaaCredentials({
    environment: params.environment,
    certPem: params.certPem,
    keyPem: params.keyPem,
    cachedToken: params.cachedToken,
    cachedSign: params.cachedSign,
    cachedExpiresAt: params.cachedExpiresAt,
  });

  const ptoVta = Math.max(1, Number.parseInt(params.pointOfSale, 10) || 1);
  const lastCompSoap = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">',
    '  <soapenv:Header/>',
    '  <soapenv:Body>',
    '    <ar:FECompUltimoAutorizado>',
    '      <ar:Auth>',
    `        <ar:Token>${escapeXml(creds.token)}</ar:Token>`,
    `        <ar:Sign>${escapeXml(creds.sign)}</ar:Sign>`,
    `        <ar:Cuit>${cuitDigits}</ar:Cuit>`,
    '      </ar:Auth>',
    `      <ar:PtoVta>${ptoVta}</ar:PtoVta>`,
    '      <ar:CbteTipo>6</ar:CbteTipo>',
    '    </ar:FECompUltimoAutorizado>',
    '  </soapenv:Body>',
    '</soapenv:Envelope>',
  ].join('\n');

  const lastResp = await callWsfeSoap(params.environment, 'FECompUltimoAutorizado', lastCompSoap);
  const errors = extractAfipErrors(lastResp);
  if (errors.length > 0) {
    throw new Error(`ARCA autenticó el certificado pero rechazó la consulta en Pto.Vta ${ptoVta}: ${errors.join('; ')}`);
  }

  const cbteNroRaw = extractXmlTag(lastResp, 'CbteNro');
  const lastAuthorizedFacturaB = cbteNroRaw ? Number(cbteNroRaw) : 0;

  return {
    ok: true,
    environment: params.environment,
    wsfeDummy,
    wsaaAuthenticated: true,
    lastAuthorizedFacturaB,
    credentials: creds,
    message: `Conexión ARCA (${params.environment}) verificada. Certificado autenticado y último comprobante Factura B PV ${String(ptoVta).padStart(4, '0')}: #${lastAuthorizedFacturaB}.`,
  };
}

function mapInvoiceTypeToAfipCode(invoiceType: InvoiceType): number {
  switch (invoiceType) {
    case 'Factura A':
      return 1;
    case 'Nota de Crédito A':
      return 3;
    case 'Factura B':
      return 6;
    case 'Nota de Crédito B':
      return 8;
    case 'Factura C':
      return 11;
    case 'Nota de Crédito C':
      return 13;
    default:
      return 6;
  }
}

function mapCustomerDocument(
  invoiceType: InvoiceType,
  rawTaxId: string,
  customerTaxCondition: string,
): { docTipo: number; docNro: string; condicionIvaReceptor: number } {
  const digits = normalizeCuitDigits(rawTaxId);
  let docTipo = 99; // Consumidor Final Sin Identificar
  let docNro = '0';

  if (digits.length === 11) {
    docTipo = 80; // CUIT
    docNro = digits;
  } else if (digits.length >= 7 && digits.length <= 8) {
    docTipo = 96; // DNI
    docNro = digits;
  } else if (invoiceType === 'Factura A' || invoiceType === 'Nota de Crédito A') {
    throw new Error('Para Factura/Nota de Crédito A en ARCA se requiere CUIT válido de 11 dígitos del receptor.');
  }

  let condicionIvaReceptor = 5; // Consumidor Final
  const cond = customerTaxCondition.toLowerCase();
  if (cond.includes('responsable inscripto')) condicionIvaReceptor = 1;
  else if (cond.includes('monotribut')) condicionIvaReceptor = 6;
  else if (cond.includes('exento')) condicionIvaReceptor = 4;

  return { docTipo, docNro, condicionIvaReceptor };
}

function mapVatRateToAfipAliquotaId(vatRate: number): number {
  if (vatRate === 10 || vatRate === 10.5) return 4;
  if (vatRate === 27) return 6;
  if (vatRate === 0) return 3;
  return 5; // 21%
}

export interface AssociatedInvoiceRef {
  invoiceType: InvoiceType;
  pointOfSale: string | number;
  invoiceNumber: string | number;
  issueDate?: Date | string;
  cuit?: string;
}

function parseAfipCbteNro(raw: string | number): number {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 ? raw : 0;
  }
  const text = String(raw || '').trim();
  if (!text) return 0;
  const tail = text.includes('-') ? text.split('-').pop() || '' : text;
  const parsed = Number.parseInt(tail.replace(/\D/g, ''), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

export function buildCbtesAsocXml(
  cbteTipo: number,
  issuerCuitDigits: string,
  assoc?: AssociatedInvoiceRef,
): string {
  const isCreditNote = cbteTipo === 3 || cbteTipo === 8 || cbteTipo === 13;
  if (!isCreditNote) return '';
  if (!assoc) {
    throw new Error(
      'Para emitir una Nota de Crédito electrónica en ARCA es obligatorio asociar el comprobante original (CbtesAsoc).',
    );
  }
  const assocTipo = mapInvoiceTypeToAfipCode(assoc.invoiceType);
  const assocPtoVta = Math.max(1, Number.parseInt(String(assoc.pointOfSale || '1'), 10) || 1);
  const assocNro = parseAfipCbteNro(assoc.invoiceNumber);
  if (!assocNro) {
    throw new Error(
      'Número de comprobante original inválido para asociar en Nota de Crédito ARCA (CbtesAsoc).',
    );
  }
  const assocCuit = normalizeCuitDigits(assoc.cuit || '') || issuerCuitDigits;
  const assocDate = assoc.issueDate ? new Date(assoc.issueDate) : new Date();
  const safeDate = Number.isNaN(assocDate.getTime()) ? new Date() : assocDate;
  const assocCbteFch = formatYyyymmdd(safeDate);

  return [
    '            <ar:CbtesAsoc>',
    '              <ar:CbteAsoc>',
    `                <ar:Tipo>${assocTipo}</ar:Tipo>`,
    `                <ar:PtoVta>${assocPtoVta}</ar:PtoVta>`,
    `                <ar:Nro>${assocNro}</ar:Nro>`,
    `                <ar:Cuit>${assocCuit}</ar:Cuit>`,
    `                <ar:CbteFch>${assocCbteFch}</ar:CbteFch>`,
    '              </ar:CbteAsoc>',
    '            </ar:CbtesAsoc>',
  ].join('\n');
}

export function buildFecaeSolicitarXml(params: {
  token: string;
  sign: string;
  cuitDigits: string;
  ptoVta: number;
  cbteTipo: number;
  nextCbte: number;
  docTipo: number;
  docNro: string;
  condicionIvaReceptor: number;
  cbteFch: string;
  impTotal: string;
  impNeto: string;
  impIva: string;
  vatAmountCents: number;
  vatRate: number;
  associatedInvoice?: AssociatedInvoiceRef;
}): string {
  const isTypeC = params.cbteTipo === 11 || params.cbteTipo === 13;
  const cbtesAsocBlock = buildCbtesAsocXml(
    params.cbteTipo,
    params.cuitDigits,
    params.associatedInvoice,
  );
  const ivaBlock =
    !isTypeC && params.vatAmountCents > 0
      ? [
          '            <ar:Iva>',
          '              <ar:AlicIva>',
          `                <ar:Id>${mapVatRateToAfipAliquotaId(params.vatRate)}</ar:Id>`,
          `                <ar:BaseImp>${params.impNeto}</ar:BaseImp>`,
          `                <ar:Importe>${params.impIva}</ar:Importe>`,
          '              </ar:AlicIva>',
          '            </ar:Iva>',
        ].join('\n')
      : '';

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">',
    '  <soapenv:Header/>',
    '  <soapenv:Body>',
    '    <ar:FECAESolicitar>',
    '      <ar:Auth>',
    `        <ar:Token>${escapeXml(params.token)}</ar:Token>`,
    `        <ar:Sign>${escapeXml(params.sign)}</ar:Sign>`,
    `        <ar:Cuit>${params.cuitDigits}</ar:Cuit>`,
    '      </ar:Auth>',
    '      <ar:FeCAEReq>',
    '        <ar:FeCabReq>',
    '          <ar:CantReg>1</ar:CantReg>',
    `          <ar:PtoVta>${params.ptoVta}</ar:PtoVta>`,
    `          <ar:CbteTipo>${params.cbteTipo}</ar:CbteTipo>`,
    '        </ar:FeCabReq>',
    '        <ar:FeDetReq>',
    '          <ar:FECAEDetRequest>',
    '            <ar:Concepto>1</ar:Concepto>',
    `            <ar:DocTipo>${params.docTipo}</ar:DocTipo>`,
    `            <ar:DocNro>${params.docNro}</ar:DocNro>`,
    `            <ar:CbteDesde>${params.nextCbte}</ar:CbteDesde>`,
    `            <ar:CbteHasta>${params.nextCbte}</ar:CbteHasta>`,
    `            <ar:CbteFch>${params.cbteFch}</ar:CbteFch>`,
    `            <ar:ImpTotal>${params.impTotal}</ar:ImpTotal>`,
    '            <ar:ImpTotConc>0.00</ar:ImpTotConc>',
    `            <ar:ImpNeto>${params.impNeto}</ar:ImpNeto>`,
    '            <ar:ImpOpEx>0.00</ar:ImpOpEx>',
    '            <ar:ImpTrib>0.00</ar:ImpTrib>',
    `            <ar:ImpIVA>${params.impIva}</ar:ImpIVA>`,
    '            <ar:MonId>PES</ar:MonId>',
    '            <ar:MonCotiz>1</ar:MonCotiz>',
    `            <ar:CondicionIVAReceptorId>${params.condicionIvaReceptor}</ar:CondicionIVAReceptorId>`,
    cbtesAsocBlock,
    ivaBlock,
    '          </ar:FECAEDetRequest>',
    '        </ar:FeDetReq>',
    '      </ar:FeCAEReq>',
    '    </ar:FECAESolicitar>',
    '  </soapenv:Body>',
    '</soapenv:Envelope>',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function requestAfipCae(params: {
  environment: AfipEnvironment;
  cuit: string;
  pointOfSale: string;
  invoiceType: InvoiceType;
  netAmountCents: number;
  vatAmountCents: number;
  vatRate: number;
  totalCents: number;
  customerTaxId: string;
  customerTaxCondition: string;
  certPem: string;
  keyPem: string;
  cachedToken?: string;
  cachedSign?: string;
  cachedExpiresAt?: Date | null;
  associatedInvoice?: AssociatedInvoiceRef;
}): Promise<{
  cae: string;
  caeDueDate: string;
  cbteNro: number;
  credentials: WsaaCredentials;
}> {
  const cuitDigits = normalizeCuitDigits(params.cuit);
  if (cuitDigits.length !== 11) {
    throw new Error('CUIT emisor inválido para ARCA/AFIP (se requieren 11 dígitos).');
  }

  const cbteTipo = mapInvoiceTypeToAfipCode(params.invoiceType);
  // Validate CbtesAsoc eagerly for Credit Notes before requesting WSAA/last receipt
  buildCbtesAsocXml(cbteTipo, cuitDigits, params.associatedInvoice);

  const creds = await obtainWsaaCredentials({
    environment: params.environment,
    certPem: params.certPem,
    keyPem: params.keyPem,
    cachedToken: params.cachedToken,
    cachedSign: params.cachedSign,
    cachedExpiresAt: params.cachedExpiresAt,
  });

  const ptoVta = Math.max(1, Number.parseInt(params.pointOfSale, 10) || 1);

  const lastCompSoap = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">',
    '  <soapenv:Header/>',
    '  <soapenv:Body>',
    '    <ar:FECompUltimoAutorizado>',
    '      <ar:Auth>',
    `        <ar:Token>${escapeXml(creds.token)}</ar:Token>`,
    `        <ar:Sign>${escapeXml(creds.sign)}</ar:Sign>`,
    `        <ar:Cuit>${cuitDigits}</ar:Cuit>`,
    '      </ar:Auth>',
    `      <ar:PtoVta>${ptoVta}</ar:PtoVta>`,
    `      <ar:CbteTipo>${cbteTipo}</ar:CbteTipo>`,
    '    </ar:FECompUltimoAutorizado>',
    '  </soapenv:Body>',
    '</soapenv:Envelope>',
  ].join('\n');

  const lastResp = await callWsfeSoap(params.environment, 'FECompUltimoAutorizado', lastCompSoap);
  const lastErrors = extractAfipErrors(lastResp);
  if (lastErrors.length > 0) {
    throw new Error(`ARCA FECompUltimoAutorizado: ${lastErrors.join('; ')}`);
  }
  const nextCbte = (Number(extractXmlTag(lastResp, 'CbteNro')) || 0) + 1;

  const { docTipo, docNro, condicionIvaReceptor } = mapCustomerDocument(
    params.invoiceType,
    params.customerTaxId,
    params.customerTaxCondition,
  );

  const isTypeC = cbteTipo === 11 || cbteTipo === 13;
  const impTotal = (params.totalCents / 100).toFixed(2);
  const impNeto = isTypeC ? impTotal : (params.netAmountCents / 100).toFixed(2);
  const impIva = isTypeC ? '0.00' : (params.vatAmountCents / 100).toFixed(2);
  const cbteFch = formatYyyymmdd(new Date());

  const caeSoap = buildFecaeSolicitarXml({
    token: creds.token,
    sign: creds.sign,
    cuitDigits,
    ptoVta,
    cbteTipo,
    nextCbte,
    docTipo,
    docNro,
    condicionIvaReceptor,
    cbteFch,
    impTotal,
    impNeto,
    impIva,
    vatAmountCents: params.vatAmountCents,
    vatRate: params.vatRate,
    associatedInvoice: params.associatedInvoice,
  });

  const caeResp = await callWsfeSoap(params.environment, 'FECAESolicitar', caeSoap);
  const resultado = extractXmlTag(caeResp, 'Resultado');
  const cae = extractXmlTag(caeResp, 'CAE');
  const caeVto = extractXmlTag(caeResp, 'CAEFchVto');
  const caeErrors = extractAfipErrors(caeResp);

  if (resultado !== 'A' || !cae) {
    throw new Error(
      `ARCA rechazó el CAE (${resultado || 'Sin resultado'}): ${caeErrors.join('; ') || 'Revisá los datos fiscales del comprobante.'}`,
    );
  }

  return {
    cae,
    caeDueDate: formatAfipDateToIso(caeVto),
    cbteNro: nextCbte,
    credentials: creds,
  };
}
