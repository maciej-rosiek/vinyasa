import type { MailConfig } from '../config/index.ts';
import type { MailService, SendMail } from './port.ts';
import { postmark } from './postmark.ts';
import { resend } from './resend.ts';
import { smtp } from './smtp.ts';
import { webhook } from './webhook.ts';

export type { Mail, MailService, SendMail } from './port.ts';

const SERVICES: MailService[] = [smtp, resend, postmark, webhook];

export function mailSender(config: MailConfig): SendMail {
  const service = SERVICES.find(({ id }) => id === config.service);
  if (!service) {
    throw new Error(`MAIL is "${config.service}", it must be one of ${SERVICES.map(({ id }) => id).join(', ')}`);
  }
  const url = config.url ?? service.defaultUrl;
  if (url === null) {
    throw new Error(`MAIL_URL is missing, the mail service "${service.id}" needs it`);
  }
  if (service.needsKey && config.key === null) {
    throw new Error(`MAIL_KEY is missing, the mail service "${service.id}" needs it`);
  }
  return service.create({ from: config.from, url: url.replace(/\/+$/, ''), key: config.key });
}
