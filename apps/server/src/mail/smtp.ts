import { createTransport } from 'nodemailer';
import type { MailService } from './port.ts';

export const smtp: MailService = {
  id: 'smtp',
  defaultUrl: null,
  needsKey: false,
  create({ from, url }) {
    const transport = createTransport(url);
    return async ({ to, subject, text }) => {
      await transport.sendMail({ from, to, subject, text });
    };
  },
};
