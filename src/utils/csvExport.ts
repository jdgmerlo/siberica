import type { CashMovement, InvoiceRecord } from '../types.ts';

function sanitizeCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  let text = String(value);
  // Neutralize spreadsheet formula injection payloads
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r;]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsvString(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
): string {
  const lines = [
    headers.map((h) => sanitizeCell(h)).join(','),
    ...rows.map((row) => row.map((cell) => sanitizeCell(cell)).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

function centsToDecimalArs(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function buildLibroIvaVentasCsv(invoices: InvoiceRecord[]): string {
  const headers = [
    'ID',
    'Fecha Emision',
    'Tipo Comprobante',
    'Punto Venta',
    'Numero Comprobante',
    'Cliente / Razon Social',
    'CUIT / DNI',
    'Condicion IVA',
    'Origen / Mesa',
    'Medio de Pago',
    'Subtotal ARS',
    'Descuento ARS',
    'Neto Gravado ARS',
    'Alicuota IVA %',
    'IVA ARS',
    'Propina ARS',
    'Total Comprobante ARS',
    'CAE',
    'Vencimiento CAE',
    'Estado',
    'Emitido Por',
  ];

  const rows = invoices.map((inv) => {
    const sign = inv.invoiceType.startsWith('Nota de Crédito') ? -1 : 1;
    return [
      inv.id,
      new Date(inv.createdAt).toLocaleString('es-AR'),
      inv.invoiceType,
      inv.pointOfSale,
      inv.invoiceNumber,
      inv.customerName,
      inv.customerTaxId || '-',
      inv.customerTaxCondition,
      inv.tableCode,
      inv.paymentMethod,
      centsToDecimalArs(sign * inv.subtotalCents),
      centsToDecimalArs(sign * inv.discountCents),
      centsToDecimalArs(sign * inv.netAmountCents),
      inv.vatRate,
      centsToDecimalArs(sign * inv.vatAmountCents),
      centsToDecimalArs(sign * inv.tipCents),
      centsToDecimalArs(sign * inv.totalCents),
      inv.cae || 'No fiscal',
      inv.caeDueDate || '-',
      inv.status,
      inv.issuedByEmail,
    ];
  });

  return buildCsvString(headers, rows);
}

export function buildCashMovementsCsv(movements: CashMovement[]): string {
  const headers = [
    'ID',
    'Caja ID',
    'Fecha / Hora',
    'Tipo',
    'Categoria',
    'Medio de Pago',
    'Descripcion',
    'Monto ARS',
    'Pedido ID',
    'Usuario',
  ];

  const rows = movements.map((m) => [
    m.id,
    m.registerId,
    new Date(m.createdAt).toLocaleString('es-AR'),
    m.type === 'income' ? 'Entrada' : 'Salida',
    m.category,
    m.paymentMethod,
    m.description,
    centsToDecimalArs(m.type === 'income' ? m.amountCents : -m.amountCents),
    m.orderId ?? '',
    m.actorEmail,
  ]);

  return buildCsvString(headers, rows);
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
