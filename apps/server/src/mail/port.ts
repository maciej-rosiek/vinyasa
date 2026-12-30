export interface Mail {
  to: string;
  subject: string;
  text: string;
  link: string;
}

export type SendMail = (mail: Mail) => Promise<void>;

export interface MailServiceSettings {
  from: string;
  url: string;
  key: string | null;
}

export interface MailService {
  id: string;
  defaultUrl: string | null;
  needsKey: boolean;
  create(settings: MailServiceSettings): SendMail;
}
