import type { MailService } from './port.ts';
import { postJson } from './post-json.ts';

export const webhook: MailService = {
  id: 'webhook',
  defaultUrl: null,
  needsKey: false,
  create:
    ({ from, url, key }) =>
    (mail) =>
      postJson(url, key === null ? {} : { authorization: `Bearer ${key}` }, { from, ...mail }),
};
