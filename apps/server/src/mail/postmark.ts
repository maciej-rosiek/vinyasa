import type { MailService } from './port.ts';
import { postJson } from './post-json.ts';

export const postmark: MailService = {
  id: 'postmark',
  defaultUrl: 'https://api.postmarkapp.com',
  needsKey: true,
  create:
    ({ from, url, key }) =>
    ({ to, subject, text }) =>
      postJson(
        `${url}/email`,
        { accept: 'application/json', 'x-postmark-server-token': key ?? '' },
        { From: from, To: to, Subject: subject, TextBody: text },
      ),
};
