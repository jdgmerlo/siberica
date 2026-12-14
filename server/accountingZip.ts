import JSZip from 'jszip';
import type { CashMovement, FiscalClosureRecord, InvoiceRecord } from '../src/types.ts';

function sanitizeCsvCell(raw: unknown): string {
  const s = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
  const formulaSafe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export async function buildAccountingExportZip(params: {
  tenantName: string;
  cuit: string;
  libroIvaCsv: string;
  invoices: InvoiceRecord[];
  movements: CashMovement[];
  closures: FiscalClosureRecord[];
}): Promise<Buffer> {
  const zip = new JSZip();

  zip.file('libro_iva_ventas.csv', `\uFEFF${params.libroIvaCsv}`);

  const movHeaders = [
    'ID',
    'Fecha',
    'CajaID',
    'Tipo',
    'Categoria',
    'MedioPago',
    'ImporteARS',
    'Descripcion',
    'PedidoID',
    'Usuario',
  ];
  const movRows = params.movements.map((m) =>
    [
      m.id,
      m.createdAt,
      m.registerId,
      m.type === 'income' ? 'Ingreso' : 'Egreso',
      m.category,
      m.paymentMethod,
      (m.amountCents / 100).toFixed(2),
      m.description,
      m.orderId ?? '',
      m.actorEmail,
    ]
      .map(sanitizeCsvCell)
      .join(','),
  );
  zip.file('movimientos_caja.csv', `\uFEFF${[movHeaders.join(','), ...movRows].join('\n')}`);

  const closureHeaders = [
    'ID',
    'Fecha',
    'TipoCierre',
    'NumeroZ',
    'PuntoVenta',
    'DesdeComprobante',
    'HastaComprobante',
    'CantFacturas',
    'CantNC',
    'NetoARS',
    'IvaARS',
    'TotalARS',
    'EfectivoARS',
    'TarjetaARS',
    'DigitalARS',
    'PropinasARS',
    'Responsable',
  ];
  const closureRows = params.closures.map((c) =>
    [
      c.id,
      c.createdAt,
      c.closureType,
      c.zNumber,
      c.pointOfSale,
      c.fromInvoiceNumber,
      c.toInvoiceNumber,
      c.invoicesCount,
      c.creditNotesCount,
      (c.netCents / 100).toFixed(2),
      (c.vatCents / 100).toFixed(2),
      (c.totalCents / 100).toFixed(2),
      (c.cashCents / 100).toFixed(2),
      (c.cardCents / 100).toFixed(2),
      (c.digitalCents / 100).toFixed(2),
      (c.tipsCents / 100).toFixed(2),
      c.issuedByEmail,
    ]
      .map(sanitizeCsvCell)
      .join(','),
  );
  zip.file('cierres_xz.csv', `\uFEFF${[closureHeaders.join(','), ...closureRows].join('\n')}`);

  zip.file(
    'facturas_detalle.json',
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        tenantName: params.tenantName,
        cuit: params.cuit,
        invoicesCount: params.invoices.length,
        invoices: params.invoices,
      },
      null,
      2,
    ),
  );

  const totalNet = params.invoices.reduce((acc, i) => acc + i.netAmountCents, 0) / 100;
  const totalVat = params.invoices.reduce((acc, i) => acc + i.vatAmountCents, 0) / 100;
  const totalGross = params.invoices.reduce((acc, i) => acc + i.totalCents, 0) / 100;

  const summary = [
    `RESTIA — PAQUETE CONTABLE MENSUAL`,
    `Local: ${params.tenantName}`,
    `CUIT: ${params.cuit || 'No configurado'}`,
    `Generado: ${new Date().toISOString()}`,
    ``,
    `Comprobantes emitidos: ${params.invoices.length}`,
    `Movimientos de caja: ${params.movements.length}`,
    `Cierres X/Z: ${params.closures.length}`,
    `Total Neto Gravado: $${totalNet.toFixed(2)} ARS`,
    `Total IVA: $${totalVat.toFixed(2)} ARS`,
    `Total Facturado: $${totalGross.toFixed(2)} ARS`,
  ].join('\n');

  zip.file('resumen_contable.txt', summary);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
