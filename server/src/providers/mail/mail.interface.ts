export interface SendMailRequest {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface MailDeliveryResult {
  status: 'SENT' | 'SKIPPED' | 'FAILED';
  error?: string;
}

export interface IMailProvider {
  sendMail(request: SendMailRequest): Promise<MailDeliveryResult>;
}
