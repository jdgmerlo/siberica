import { buildAccountingExportZip } from '../../../server/accountingZip.ts';
import { buildLibroIvaVentasCsv } from '../../utils/csvExport.ts';
import { assertTenantFeature, getCashierWorkspace } from '../repository.ts';

export async function generateAccountingZipForTenant(tenantId: number): Promise<{
  filename: string;
  buffer: Buffer;
}> {
  await assertTenantFeature(tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');
  const cashierWs = await getCashierWorkspace(tenantId);
  const libroIvaCsv = buildLibroIvaVentasCsv(cashierWs.invoices as never[]);
  const buffer = await buildAccountingExportZip({
    tenantName: cashierWs.fiscalConfig?.legalName || 'Restaurante',
    cuit: cashierWs.fiscalConfig?.cuit || '',
    libroIvaCsv,
    invoices: cashierWs.invoices as never[],
    movements: cashierWs.movements as never[],
    closures: cashierWs.fiscalClosures as never[],
  });
  const slug = new Date().toISOString().slice(0, 10);
  return {
    filename: `siberica-contabilidad-${tenantId}-${slug}.zip`,
    buffer,
  };
}
