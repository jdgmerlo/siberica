import net from 'node:net';
import { assertSafePrinterTcpTarget } from '../../src/db/repositories/shared.ts';
import type { EscPosPrinterPort } from '../ports/index.ts';

const BLOCKED_PRINTER_INFRA_PORTS = new Set([22, 23, 25, 445, 2375, 2376, 3306, 5432, 6379, 27017]);

export class TcpEscPosPrinterAdapter implements EscPosPrinterPort {
  async sendRawTicketTcp(host: string, port: number, payload: Buffer): Promise<void> {
    if (!Number.isInteger(port) || port < 1 || port > 65535 || BLOCKED_PRINTER_INFRA_PORTS.has(port)) {
      throw new Error('Puerto de impresora inválido o bloqueado por seguridad.');
    }
    const safeIp = await assertSafePrinterTcpTarget(host);
    await new Promise<void>((resolve, reject) => {
      const socket = new net.Socket();
      let settled = false;
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (err) reject(err);
        else resolve();
      };
      socket.setTimeout(3500);
      socket.once('timeout', () =>
        finish(new Error(`Tiempo agotado conectando con la impresora ${safeIp}:${port}`)),
      );
      socket.once('error', (err) =>
        finish(new Error(`Error de red con la impresora (${safeIp}:${port}): ${err.message}`)),
      );
      socket.connect(port, safeIp, () => {
        socket.write(payload, (writeErr) => {
          if (writeErr) finish(writeErr);
          else {
            socket.end();
            finish();
          }
        });
      });
    });
  }
}
