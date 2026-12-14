import type { InvoiceRecord, OrderItem, ProductStation } from '../types.ts';

function normalizeAscii(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function encodeAscii(str: string): Uint8Array {
  const clean = normalizeAscii(str);
  const out = new Uint8Array(clean.length);
  for (let i = 0; i < clean.length; i += 1) {
    out[i] = clean.charCodeAt(i) & 0x7f;
  }
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function padLine(left: string, right: string, width: number): string {
  const l = normalizeAscii(left).trim();
  const r = normalizeAscii(right).trim();
  if (l.length + r.length + 1 <= width) {
    return `${l}${' '.repeat(width - l.length - r.length)}${r}`;
  }
  const maxLeft = Math.max(4, width - r.length - 1);
  return `${l.slice(0, maxLeft)} ${r}`;
}

function wrapText(text: string, width: number, indent = ''): string[] {
  const clean = normalizeAscii(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = indent;
  for (const w of words) {
    if (current.length + w.length + 1 > width && current.trim().length > 0) {
      lines.push(current);
      current = `${indent}${w}`;
    } else {
      current = current === indent ? `${indent}${w}` : `${current} ${w}`;
    }
  }
  if (current.trim().length > 0) lines.push(current);
  return lines;
}

function moneyARS(cents: number): string {
  const pesos = Math.round(cents / 100);
  return `$${pesos.toLocaleString('es-AR')}`;
}

// Standard ESC/POS command primitives
const ESC = 0x1b;
const GS = 0x1d;
const CMD_INIT = new Uint8Array([ESC, 0x40]); // ESC @
const CMD_ALIGN_LEFT = new Uint8Array([ESC, 0x61, 0x00]);
const CMD_ALIGN_CENTER = new Uint8Array([ESC, 0x61, 0x01]);
const CMD_BOLD_ON = new Uint8Array([ESC, 0x45, 0x01]);
const CMD_BOLD_OFF = new Uint8Array([ESC, 0x45, 0x00]);
const CMD_SIZE_NORMAL = new Uint8Array([GS, 0x21, 0x00]);
const CMD_SIZE_DOUBLE = new Uint8Array([GS, 0x21, 0x11]);
const CMD_CUT_PARTIAL = new Uint8Array([GS, 0x56, 0x42, 0x03]); // GS V B 3

export interface KitchenTicketParams {
  tenantName: string;
  station: ProductStation | 'all';
  orderId: number;
  tableCode: string;
  createdAt: string;
  items: OrderItem[];
  customerNotes?: string;
  paperWidthMm?: 58 | 80;
}

export function buildKitchenTicketText(params: KitchenTicketParams): string {
  const cols = params.paperWidthMm === 58 ? 32 : 48;
  const divider = '-'.repeat(cols);
  const stationTitle =
    params.station === 'bar'
      ? 'COMANDA BARRA / CAFETERIA'
      : params.station === 'kitchen'
        ? 'COMANDA COCINA'
        : 'COMANDA GENERAL';

  const lines: string[] = [
    params.tenantName.toUpperCase(),
    stationTitle,
    divider,
    padLine(`MESA: ${params.tableCode}`, `PEDIDO #${params.orderId}`, cols),
    `Hora: ${new Date(params.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}`,
    divider,
  ];

  for (const item of params.items) {
    lines.push(...wrapText(`${item.quantity}x ${item.productName}`, cols));
    if (item.variantName) {
      lines.push(...wrapText(`Tamano: ${item.variantName}`, cols, '   '));
    }
    if (item.modifiersSummary && item.modifiersSummary.length > 0) {
      lines.push(...wrapText(`+ ${item.modifiersSummary.join(', ')}`, cols, '   '));
    }
    if (item.notes) {
      lines.push(...wrapText(`NOTA: ${item.notes}`, cols, '   * '));
    }
  }

  if (params.customerNotes && params.customerNotes.trim()) {
    lines.push(divider);
    lines.push(...wrapText(`OBS. MESA: ${params.customerNotes}`, cols));
  }
  lines.push(divider);
  lines.push('SIBERICA POS Termico');
  return lines.join('\n');
}

export function buildKitchenTicketEscPos(params: KitchenTicketParams): Uint8Array {
  const cols = params.paperWidthMm === 58 ? 32 : 48;
  const divider = `${'-'.repeat(cols)}\n`;
  const stationTitle =
    params.station === 'bar'
      ? 'COMANDA BARRA\n'
      : params.station === 'kitchen'
        ? 'COMANDA COCINA\n'
        : 'COMANDA\n';

  const parts: Uint8Array[] = [
    CMD_INIT,
    CMD_ALIGN_CENTER,
    CMD_BOLD_ON,
    encodeAscii(`${params.tenantName.toUpperCase()}\n`),
    CMD_SIZE_DOUBLE,
    encodeAscii(stationTitle),
    CMD_SIZE_NORMAL,
    encodeAscii(`MESA ${params.tableCode}  ·  #${params.orderId}\n`),
    CMD_BOLD_OFF,
    CMD_ALIGN_LEFT,
    encodeAscii(
      `Fecha: ${new Date(params.createdAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}\n`,
    ),
    encodeAscii(divider),
  ];

  for (const item of params.items) {
    parts.push(CMD_BOLD_ON);
    for (const ln of wrapText(`${item.quantity}x ${item.productName}`, cols)) {
      parts.push(encodeAscii(`${ln}\n`));
    }
    parts.push(CMD_BOLD_OFF);
    if (item.variantName) {
      for (const ln of wrapText(`Var: ${item.variantName}`, cols, '   ')) {
        parts.push(encodeAscii(`${ln}\n`));
      }
    }
    if (item.modifiersSummary && item.modifiersSummary.length > 0) {
      for (const ln of wrapText(`+ ${item.modifiersSummary.join(', ')}`, cols, '   ')) {
        parts.push(encodeAscii(`${ln}\n`));
      }
    }
    if (item.notes) {
      for (const ln of wrapText(`NOTA: ${item.notes}`, cols, '   * ')) {
        parts.push(encodeAscii(`${ln}\n`));
      }
    }
  }

  if (params.customerNotes && params.customerNotes.trim()) {
    parts.push(encodeAscii(divider));
    parts.push(CMD_BOLD_ON);
    for (const ln of wrapText(`OBS MESA: ${params.customerNotes}`, cols)) {
      parts.push(encodeAscii(`${ln}\n`));
    }
    parts.push(CMD_BOLD_OFF);
  }

  parts.push(encodeAscii(divider));
  parts.push(encodeAscii('\n\n\n'));
  parts.push(CMD_CUT_PARTIAL);
  return concatBytes(parts);
}

export function buildInvoiceReceiptEscPos(params: {
  legalName: string;
  cuit?: string;
  taxCondition?: string;
  iibb?: string;
  invoice: InvoiceRecord;
  paperWidthMm?: 58 | 80;
}): Uint8Array {
  const cols = params.paperWidthMm === 58 ? 32 : 48;
  const divider = `${'-'.repeat(cols)}\n`;
  const inv = params.invoice;

  const parts: Uint8Array[] = [
    CMD_INIT,
    CMD_ALIGN_CENTER,
    CMD_BOLD_ON,
    encodeAscii(`${params.legalName.toUpperCase()}\n`),
    CMD_BOLD_OFF,
  ];
  if (params.cuit) parts.push(encodeAscii(`CUIT: ${params.cuit}\n`));
  if (params.taxCondition) parts.push(encodeAscii(`${params.taxCondition}\n`));
  if (params.iibb) parts.push(encodeAscii(`IIBB: ${params.iibb}\n`));

  parts.push(
    CMD_ALIGN_LEFT,
    encodeAscii(divider),
    CMD_BOLD_ON,
    encodeAscii(`${padLine(inv.invoiceType, `N° ${inv.invoiceNumber}`, cols)}\n`),
    CMD_BOLD_OFF,
    encodeAscii(`Fecha: ${new Date(inv.createdAt).toLocaleString('es-AR')}\n`),
    encodeAscii(`Cliente: ${inv.customerName}${inv.customerTaxId ? ` (${inv.customerTaxId})` : ''}\n`),
    encodeAscii(`Origen: ${inv.tableCode}\n`),
    encodeAscii(divider),
    encodeAscii(`${padLine('Subtotal', moneyARS(inv.subtotalCents), cols)}\n`),
  );

  if (inv.discountCents > 0) {
    parts.push(encodeAscii(`${padLine('Descuento', `-${moneyARS(inv.discountCents)}`, cols)}\n`));
  }
  parts.push(
    encodeAscii(`${padLine('Neto Gravado', moneyARS(inv.netAmountCents), cols)}\n`),
    encodeAscii(`${padLine(`IVA (${inv.vatRate}%)`, moneyARS(inv.vatAmountCents), cols)}\n`),
  );
  if (inv.tipCents > 0) {
    parts.push(encodeAscii(`${padLine('Propina', moneyARS(inv.tipCents), cols)}\n`));
  }
  parts.push(
    encodeAscii(divider),
    CMD_BOLD_ON,
    CMD_SIZE_DOUBLE,
    encodeAscii(`${padLine('TOTAL', moneyARS(inv.totalCents), Math.floor(cols / 2))}\n`),
    CMD_SIZE_NORMAL,
    CMD_BOLD_OFF,
    encodeAscii(divider),
  );
  if (inv.cae) {
    parts.push(
      CMD_ALIGN_CENTER,
      encodeAscii(`CAE: ${inv.cae}\n`),
      encodeAscii(`Vto CAE: ${inv.caeDueDate}\n`),
    );
  }
  parts.push(encodeAscii('\nGracias por su visita\n\n\n'), CMD_CUT_PARTIAL);
  return concatBytes(parts);
}

interface WebSerialPort {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  writable: WritableStream<Uint8Array> | null;
}

interface NavigatorWithSerial {
  serial?: {
    getPorts(): Promise<WebSerialPort[]>;
    requestPort(): Promise<WebSerialPort>;
  };
}

let cachedSerialPort: WebSerialPort | null = null;

export function isWebSerialSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as unknown as NavigatorWithSerial).serial);
}

export async function sendEscPosOverWebSerial(
  bytes: Uint8Array,
  allowPrompt = true,
  baudRate = 9600,
): Promise<{ printed: boolean; reason?: string }> {
  if (typeof navigator === 'undefined') {
    return { printed: false, reason: 'Entorno sin navegador.' };
  }
  const serial = (navigator as unknown as NavigatorWithSerial).serial;
  if (!serial) {
    return {
      printed: false,
      reason: 'Tu navegador no permite impresión USB directa (usá Chrome o Edge en computadora, o configurá impresión por red del local).',
    };
  }

  let port = cachedSerialPort;
  if (!port) {
    const existingPorts = await serial.getPorts();
    if (existingPorts.length > 0) {
      port = existingPorts[0];
    } else if (allowPrompt) {
      port = await serial.requestPort();
    }
  }

  if (!port) {
    return {
      printed: false,
      reason: 'Ninguna impresora USB/COM vinculada aún.',
    };
  }

  cachedSerialPort = port;
  if (!port.writable) {
    await port.open({ baudRate });
  }
  const writer = port.writable?.getWriter();
  if (!writer) {
    throw new Error('No se pudo abrir canal de escritura hacia la impresora térmica.');
  }
  try {
    await writer.write(bytes);
  } finally {
    writer.releaseLock();
  }
  return { printed: true };
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
