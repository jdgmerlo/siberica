import { eq } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import { decryptSecret } from './cryptoSecrets.ts';
import { createPool, db } from '../src/db/index.ts';
import { rlsTxStorage, runWithGlobalRls, runWithTenantRls } from '../src/db/rls.ts';
import { messageDeliveries, saasSettings, tenants } from '../src/db/schema.ts';

export interface SmtpTestOverride {
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpPass?: string;
  smtpFromEmail?: string;
  smtpReplyTo?: string;
}

export interface DispatchEmailInput {
  tenantId?: number | null;
  to: string;
  subject: string;
  text: string;
  html?: string;
  eventType?: string;
  smtpOverride?: SmtpTestOverride;
}

export interface WhatsAppTemplatePayload {
  name: string;
  languageCode?: string;
  bodyParameters?: string[];
}

export interface DispatchWhatsAppInput {
  tenantId: number;
  toPhone: string;
  body: string;
  eventType?: string;
  template?: WhatsAppTemplatePayload;
}

export interface MessagingDispatchResult {
  deliveryId: number;
  status: 'sent' | 'simulated' | 'failed';
  providerMessageId: string;
  errorMessage: string;
}

export interface MessagingStorePort {
  getGlobalSettings(): Promise<{
    smtpHost?: string | null;
    smtpPort?: number | null;
    smtpSecure?: boolean | null;
    smtpUser?: string | null;
    smtpPass?: string | null;
    smtpFromEmail?: string | null;
    smtpReplyTo?: string | null;
    supportEmail?: string | null;
    whatsappPhoneNumberId?: string | null;
    whatsappAccessToken?: string | null;
  } | null>;
  getTenantWhatsappConfig(tenantId: number): Promise<{
    whatsappEnabled: boolean;
    whatsappPhoneNumberId: string;
    whatsappAccessToken: string;
  } | null>;
  logDelivery(entry: {
    tenantId: number | null;
    channel: 'email' | 'whatsapp';
    recipient: string;
    subject: string;
    body: string;
    eventType: string;
    status: 'sent' | 'simulated' | 'failed';
    providerMessageId: string;
    errorMessage: string;
  }): Promise<{ id: number; providerMessageId: string; errorMessage: string }>;
}

const defaultDrizzleMessagingStore: MessagingStorePort = {
  async getGlobalSettings() {
    const read = async () => {
      const [row] = await db.select().from(saasSettings).limit(1);
      return row ?? null;
    };
    if (rlsTxStorage.getStore()) {
      return read();
    }
    return runWithGlobalRls(createPool(), read);
  },
  async getTenantWhatsappConfig(tenantId) {
    return runWithTenantRls(createPool(), tenantId, async () => {
      const [row] = await db
        .select({
          whatsappEnabled: tenants.whatsappEnabled,
          whatsappPhoneNumberId: tenants.whatsappPhoneNumberId,
          whatsappAccessToken: tenants.whatsappAccessToken,
        })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      return row ?? null;
    });
  },
  async logDelivery(entry) {
    const execInsert = async () => {
      const [logged] = await db.insert(messageDeliveries).values(entry).returning();
      return {
        id: logged.id,
        providerMessageId: logged.providerMessageId,
        errorMessage: logged.errorMessage,
      };
    };
    if (entry.tenantId && Number.isInteger(entry.tenantId) && entry.tenantId > 0) {
      return runWithTenantRls(createPool(), entry.tenantId, execInsert);
    }
    return runWithGlobalRls(createPool(), execInsert);
  },
};

function normalizeSmtpPassword(host: string, rawPass: string): string {
  const trimmed = String(rawPass || '').trim();
  if (!trimmed) return '';
  const lowerHost = host.toLowerCase();
  const looksLikeGoogleAppPass = /^[a-z]{4}(\s+[a-z]{4}){3}$/i.test(trimmed);
  if (lowerHost.includes('gmail.com') || lowerHost.includes('googlemail.com') || looksLikeGoogleAppPass) {
    return trimmed.replace(/\s+/g, '');
  }
  return trimmed;
}

function formatSmtpDiagnosticError(host: string, port: number, rawMessage: string): string {
  const msg = String(rawMessage || 'Error conectando con el servidor de correo.').trim();
  const lower = msg.toLowerCase();
  const isGmail = host.toLowerCase().includes('gmail.com') || host.toLowerCase().includes('googlemail.com');

  if (
    lower.includes('535') ||
    lower.includes('username and password not accepted') ||
    lower.includes('534-5.7.9') ||
    lower.includes('application-specific password') ||
    lower.includes('invalid login')
  ) {
    return isGmail
      ? `${msg} | Causa probable: Gmail no acepta tu contraseña habitual. Activá Verificación en 2 pasos en esa cuenta y generá una "Contraseña de aplicación" de 16 caracteres en myaccount.google.com/apppasswords.`
      : `${msg} | Causa probable: Usuario o clave rechazados por ${host}. Verificá que el usuario y la contraseña de correo sean correctos.`;
  }

  if (lower.includes('534-5.7.14') || lower.includes('webloginrequired')) {
    return `${msg} | Causa probable: Google bloqueó el acceso desde este servidor. Usá una "Contraseña de aplicación" (con Verificación en 2 pasos) o un servicio de envío dedicado.`;
  }

  if (
    lower.includes('wrong version number') ||
    lower.includes('ssl routines') ||
    lower.includes('eproto') ||
    lower.includes('tls')
  ) {
    return `${msg} | Causa probable: Desajuste de cifrado con el puerto ${port}. Usá Puerto 465 con conexión segura directa activa, o Puerto 587 con esa casilla desactivada.`;
  }

  if (
    lower.includes('etimedout') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('esocket') ||
    lower.includes('greeting never received') ||
    lower.includes('connection timeout')
  ) {
    return `${msg} | Causa probable: No hubo conexión con ${host}:${port} (puerto bloqueado o servidor inaccesible). Probá un proveedor de envío por conexión web directa (puerto 443).`;
  }

  return msg;
}

export function normalizePhoneForWhatsApp(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('54') && digits.length >= 12) return digits;
  if (digits.startsWith('0')) return `549${digits.slice(1)}`;
  if (digits.length === 10) return `549${digits}`;
  return digits;
}

export function buildWhatsAppCloudPayload(
  normalizedPhone: string,
  body: string,
  template?: WhatsAppTemplatePayload,
) {
  const tplName = String(template?.name || '').trim();
  if (tplName) {
    const languageCode = String(template?.languageCode || 'es_AR').trim() || 'es_AR';
    const params = Array.isArray(template?.bodyParameters)
      ? template.bodyParameters.map((v) => ({
          type: 'text' as const,
          text: String(v ?? '').trim().slice(0, 1024) || '-',
        }))
      : [];
    return {
      messaging_product: 'whatsapp' as const,
      to: normalizedPhone,
      type: 'template' as const,
      template: {
        name: tplName,
        language: { code: languageCode },
        ...(params.length > 0
          ? {
              components: [
                {
                  type: 'body' as const,
                  parameters: params,
                },
              ],
            }
          : {}),
      },
    };
  }
  return {
    messaging_product: 'whatsapp' as const,
    to: normalizedPhone,
    type: 'text' as const,
    text: { preview_url: false, body },
  };
}

export function createMessagingService(store: MessagingStorePort = defaultDrizzleMessagingStore) {
  async function getGlobalMessagingConfig(override?: SmtpTestOverride) {
    const row = await store.getGlobalSettings();
    const smtpHost = (
      override?.smtpHost !== undefined ? override.smtpHost : row?.smtpHost || process.env.SMTP_HOST || ''
    ).trim();
    const rawPort = Number(
      override?.smtpPort !== undefined ? override.smtpPort : row?.smtpPort || process.env.SMTP_PORT || 587,
    );
    const resolvedPort = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 587;
    const rawSecure =
      override?.smtpSecure !== undefined
        ? Boolean(override.smtpSecure)
        : Boolean(row?.smtpSecure ?? (process.env.SMTP_SECURE === 'true'));
    const smtpSecure = resolvedPort === 465 ? true : resolvedPort === 587 ? false : rawSecure;
    const smtpUser = (
      override?.smtpUser !== undefined ? override.smtpUser : row?.smtpUser || process.env.SMTP_USER || ''
    ).trim();
    const rawPass =
      override?.smtpPass !== undefined && override.smtpPass.trim() !== ''
        ? override.smtpPass
        : decryptSecret(row?.smtpPass) || process.env.SMTP_PASS || '';
    const smtpPass = normalizeSmtpPassword(smtpHost, rawPass);
    const smtpFromEmail = (
      (override?.smtpFromEmail !== undefined ? override.smtpFromEmail : row?.smtpFromEmail) ||
      process.env.SMTP_FROM ||
      smtpUser ||
      'no-reply@siberica.app'
    ).trim();
    const smtpReplyTo = (
      (override?.smtpReplyTo !== undefined ? override.smtpReplyTo : row?.smtpReplyTo) ||
      process.env.SMTP_REPLY_TO ||
      row?.supportEmail ||
      process.env.OWNER_EMAIL ||
      ''
    ).trim();
    const whatsappPhoneNumberId = (
      row?.whatsappPhoneNumberId ||
      process.env.WHATSAPP_PHONE_NUMBER_ID ||
      ''
    ).trim();
    const whatsappAccessToken = (
      decryptSecret(row?.whatsappAccessToken) ||
      process.env.WHATSAPP_ACCESS_TOKEN ||
      ''
    ).trim();

    return {
      smtpHost,
      smtpPort: resolvedPort,
      smtpSecure,
      smtpUser,
      smtpPass,
      smtpFromEmail,
      smtpReplyTo,
      whatsappPhoneNumberId,
      whatsappAccessToken,
    };
  }

  async function dispatchTransactionalEmail(
    input: DispatchEmailInput,
  ): Promise<MessagingDispatchResult> {
    const to = String(input.to || '').trim().toLowerCase();
    const subject = String(input.subject || '').trim().slice(0, 220);
    const text = String(input.text || '').trim();
    const eventType = String(input.eventType || 'general').trim();
    const tenantId = input.tenantId ?? null;

    if (!to || !to.includes('@')) {
      const logged = await store.logDelivery({
        tenantId,
        channel: 'email',
        recipient: to || 'sin-email',
        subject,
        body: text,
        eventType,
        status: 'failed',
        providerMessageId: '',
        errorMessage: 'Dirección de email inválida.',
      });
      return {
        deliveryId: logged.id,
        status: 'failed',
        providerMessageId: '',
        errorMessage: 'Dirección de email inválida.',
      };
    }

    const cfg = await getGlobalMessagingConfig(input.smtpOverride);
    const isResendHttpCapable =
      cfg.smtpPass.startsWith('re_') &&
      (!cfg.smtpHost || cfg.smtpHost.toLowerCase().includes('resend.com'));
    const isBrevoHttpCapable = cfg.smtpPass.startsWith('xkeysib-');

    if (
      (!cfg.smtpHost && !isResendHttpCapable && !isBrevoHttpCapable) ||
      (!cfg.smtpUser && !isResendHttpCapable && !isBrevoHttpCapable) ||
      !cfg.smtpPass
    ) {
      const logged = await store.logDelivery({
        tenantId,
        channel: 'email',
        recipient: to,
        subject,
        body: text,
        eventType,
        status: 'simulated',
        providerMessageId: `sim-email-${Date.now()}`,
        errorMessage:
          'Configuración de correo incompleta en Owner (falta servidor, usuario o contraseña); envío guardado solo en historial.',
      });
      return {
        deliveryId: logged.id,
        status: 'simulated',
        providerMessageId: logged.providerMessageId,
        errorMessage: logged.errorMessage,
      };
    }

    try {
      let messageId = '';

      if (isResendHttpCapable) {
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.smtpPass}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: cfg.smtpFromEmail.includes('@')
              ? cfg.smtpFromEmail
              : 'SIBERICA <onboarding@resend.dev>',
            to: [to],
            ...(cfg.smtpReplyTo ? { reply_to: cfg.smtpReplyTo } : {}),
            subject,
            text,
            ...(input.html ? { html: input.html } : {}),
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
        });
        const resBody = (await resp.json().catch(() => ({}))) as {
          id?: string;
          message?: string;
          name?: string;
        };
        if (!resp.ok) {
          throw new Error(
            resBody.message || resBody.name || `Error del servicio de correo (${resp.status})`,
          );
        }
        messageId = String(resBody.id || `resend-${Date.now()}`);
      } else if (isBrevoHttpCapable) {
        const senderEmailMatch = cfg.smtpFromEmail.match(/<([^>]+)>/);
        const senderEmail = senderEmailMatch ? senderEmailMatch[1].trim() : cfg.smtpFromEmail;
        const senderName = senderEmailMatch
          ? cfg.smtpFromEmail.replace(/<[^>]+>/, '').trim()
          : 'SIBERICA';
        const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': cfg.smtpPass,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            sender: { name: senderName || 'SIBERICA', email: senderEmail },
            to: [{ email: to }],
            ...(cfg.smtpReplyTo ? { replyTo: { email: cfg.smtpReplyTo } } : {}),
            subject,
            textContent: text,
            ...(input.html ? { htmlContent: input.html } : {}),
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(12_000),
        });
        const resBody = (await resp.json().catch(() => ({}))) as {
          messageId?: string;
          message?: string;
        };
        if (!resp.ok) {
          throw new Error(resBody.message || `Error del servicio de correo (${resp.status})`);
        }
        messageId = String(resBody.messageId || `brevo-${Date.now()}`);
      } else {
        const transporter = nodemailer.createTransport({
          host: cfg.smtpHost,
          port: cfg.smtpPort,
          secure: cfg.smtpSecure,
          requireTLS: cfg.smtpPort === 587,
          auth: {
            user: cfg.smtpUser,
            pass: cfg.smtpPass,
          },
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 12_000,
        });

        const info = await transporter.sendMail({
          from: cfg.smtpFromEmail,
          ...(cfg.smtpReplyTo ? { replyTo: cfg.smtpReplyTo } : {}),
          to,
          subject,
          text,
          html: input.html,
        });
        messageId = String(info.messageId || `smtp-${Date.now()}`);
      }

      const logged = await store.logDelivery({
        tenantId,
        channel: 'email',
        recipient: to,
        subject,
        body: text,
        eventType,
        status: 'sent',
        providerMessageId: messageId,
        errorMessage: '',
      });

      return {
        deliveryId: logged.id,
        status: 'sent',
        providerMessageId: messageId,
        errorMessage: '',
      };
    } catch (err) {
      const rawMsg =
        err instanceof Error ? err.message : 'Error conectando con el servidor de correo.';
      const errMsg = formatSmtpDiagnosticError(cfg.smtpHost, cfg.smtpPort, rawMsg);
      const logged = await store.logDelivery({
        tenantId,
        channel: 'email',
        recipient: to,
        subject,
        body: text,
        eventType,
        status: 'failed',
        providerMessageId: '',
        errorMessage: errMsg.slice(0, 500),
      });

      return {
        deliveryId: logged.id,
        status: 'failed',
        providerMessageId: '',
        errorMessage: errMsg,
      };
    }
  }

  async function dispatchWhatsAppMessage(
    input: DispatchWhatsAppInput,
  ): Promise<MessagingDispatchResult> {
    const normalizedPhone = normalizePhoneForWhatsApp(input.toPhone);
    const body = String(input.body || '').trim();
    const eventType = String(input.eventType || 'whatsapp_alert').trim();

    if (!normalizedPhone) {
      const logged = await store.logDelivery({
        tenantId: input.tenantId,
        channel: 'whatsapp',
        recipient: input.toPhone || 'sin-telefono',
        subject: 'WhatsApp',
        body,
        eventType,
        status: 'failed',
        providerMessageId: '',
        errorMessage: 'Teléfono vacío o inválido para WhatsApp.',
      });
      return {
        deliveryId: logged.id,
        status: 'failed',
        providerMessageId: '',
        errorMessage: logged.errorMessage,
      };
    }

    const tenantRow = await store.getTenantWhatsappConfig(input.tenantId);
    const globalCfg = await getGlobalMessagingConfig();

    const phoneNumberId =
      (tenantRow?.whatsappPhoneNumberId || '').trim() || globalCfg.whatsappPhoneNumberId;
    const tenantToken = decryptSecret(tenantRow?.whatsappAccessToken).trim();
    const accessToken = tenantToken || globalCfg.whatsappAccessToken;
    const tenantWaEnabled = tenantRow ? tenantRow.whatsappEnabled : false;
    const logSubject = input.template?.name?.trim()
      ? `WhatsApp Template (${input.template.name.trim()})`
      : 'WhatsApp Empresarial';

    if (!phoneNumberId || !accessToken || (!tenantWaEnabled && !tenantToken)) {
      const logged = await store.logDelivery({
        tenantId: input.tenantId,
        channel: 'whatsapp',
        recipient: `+${normalizedPhone}`,
        subject: logSubject,
        body,
        eventType,
        status: 'simulated',
        providerMessageId: `sim-wa-${Date.now()}`,
        errorMessage:
          'WhatsApp empresarial sin credenciales activas; mensaje guardado en historial para envío manual.',
      });
      return {
        deliveryId: logged.id,
        status: 'simulated',
        providerMessageId: logged.providerMessageId,
        errorMessage: logged.errorMessage,
      };
    }

    try {
      const cloudPayload = buildWhatsAppCloudPayload(normalizedPhone, body, input.template);
      const resp = await fetch(
        `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(cloudPayload),
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        },
      );

      const data = (await resp.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };

      if (!resp.ok) {
        const errMsg = data?.error?.message || `Error de WhatsApp (${resp.status})`;
        const logged = await store.logDelivery({
          tenantId: input.tenantId,
          channel: 'whatsapp',
          recipient: `+${normalizedPhone}`,
          subject: logSubject,
          body,
          eventType,
          status: 'failed',
          providerMessageId: '',
          errorMessage: errMsg.slice(0, 500),
        });
        return {
          deliveryId: logged.id,
          status: 'failed',
          providerMessageId: '',
          errorMessage: errMsg,
        };
      }

      const waId = String(data?.messages?.[0]?.id || `wa-${Date.now()}`);
      const logged = await store.logDelivery({
        tenantId: input.tenantId,
        channel: 'whatsapp',
        recipient: `+${normalizedPhone}`,
        subject: logSubject,
        body,
        eventType,
        status: 'sent',
        providerMessageId: waId,
        errorMessage: '',
      });

      return {
        deliveryId: logged.id,
        status: 'sent',
        providerMessageId: waId,
        errorMessage: '',
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Error de red enviando WhatsApp.';
      const logged = await store.logDelivery({
        tenantId: input.tenantId,
        channel: 'whatsapp',
        recipient: `+${normalizedPhone}`,
        subject: 'WhatsApp Empresarial',
        body,
        eventType,
        status: 'failed',
        providerMessageId: '',
        errorMessage: errMsg.slice(0, 500),
      });
      return {
        deliveryId: logged.id,
        status: 'failed',
        providerMessageId: '',
        errorMessage: errMsg,
      };
    }
  }

  return {
    dispatchTransactionalEmail,
    dispatchWhatsAppMessage,
  };
}

const defaultMessagingService = createMessagingService();

export const dispatchTransactionalEmail = defaultMessagingService.dispatchTransactionalEmail;
export const dispatchWhatsAppMessage = defaultMessagingService.dispatchWhatsAppMessage;
