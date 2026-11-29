import nodemailer, { type Transporter } from 'nodemailer';
import { loadEnv, type ServerEnv } from '../../config/env.js';
import type {
  IMailProvider,
  MailDeliveryResult,
  SendMailRequest,
} from './mail.interface.js';

function sanitizeMailError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/\s+/g, ' ').trim().slice(0, 480) || 'فشل إرسال البريد الإلكتروني.';
}

export class NoopLogMailProvider implements IMailProvider {
  async sendMail(_request: SendMailRequest): Promise<MailDeliveryResult> {
    return { status: 'SKIPPED' };
  }
}

export class NodemailerProvider implements IMailProvider {
  private readonly transporter: Transporter;
  private readonly fromAddress: string;

  constructor(env: ServerEnv) {
    this.fromAddress = env.SMTP_FROM;
    this.transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER
        ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
        : undefined,
      connectionTimeout: 3000,
      greetingTimeout: 3000,
      socketTimeout: 5000,
    });
  }

  async sendMail(request: SendMailRequest): Promise<MailDeliveryResult> {
    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to: request.to,
        subject: request.subject,
        html: request.html,
        text: request.text,
      });
      return { status: 'SENT' };
    } catch (err) {
      return {
        status: 'FAILED',
        error: sanitizeMailError(err),
      };
    }
  }
}

let customMailProvider: IMailProvider | null = null;
let cachedEnvSignature: string | null = null;
let cachedDefaultProvider: IMailProvider | null = null;

export function setMailProviderForTests(provider: IMailProvider | null): void {
  customMailProvider = provider;
}

export function getMailProvider(): IMailProvider {
  if (customMailProvider) {
    return customMailProvider;
  }

  const env = loadEnv();
  const signature = `${env.SMTP_ENABLED}:${env.SMTP_HOST}:${env.SMTP_PORT}:${env.SMTP_USER}:${env.SMTP_FROM}`;
  if (cachedDefaultProvider && cachedEnvSignature === signature) {
    return cachedDefaultProvider;
  }

  cachedEnvSignature = signature;
  cachedDefaultProvider = env.SMTP_ENABLED
    ? new NodemailerProvider(env)
    : new NoopLogMailProvider();
  return cachedDefaultProvider;
}
