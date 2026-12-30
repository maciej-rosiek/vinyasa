import type { MailService } from './port.ts';
import { postJson } from './post-json.ts';

export const resend: MailService = {
  id: 'resend',
  defaultUrl: 'https://api.resend.com',
  needsKey: true,
  create:
    ({ from, url, key }) =>
    ({ to, subject, text }) =>
      postJson(`${url}/emails`, { authorization: `Bearer ${key}` }, { from, to: [to], subject, text }),
};
