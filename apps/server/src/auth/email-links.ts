import type { SendMail } from '../mail/index.ts';
import { tables } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';
import type { Identity } from './identity.ts';
import { hashOfToken, newToken } from './tokens.ts';

const MINUTES_VALID = 15;
const MAX_OPEN_LINKS = 5;

export class EmailLinks {
  readonly #database: Database;
  readonly #send: SendMail;
  readonly #origin: string;

  constructor(database: Database, send: SendMail, origin: string) {
    this.#database = database;
    this.#send = send;
    this.#origin = origin;
  }

  async send(email: string): Promise<void> {
    await this.#database.remove(tables.emailLinks, { created_at: { below: this.#oldestValid() } });
    if ((await this.#database.count(tables.emailLinks, { email })) >= MAX_OPEN_LINKS) {
      return;
    }
    const token = newToken();
    await this.#database.insert(tables.emailLinks, { token_hash: hashOfToken(token), email, created_at: Date.now() });
    const link = `${this.#origin}/sign-in#${token}`;
    await this.#send({
      to: email,
      link,
      subject: 'Your link to sign in to Vinyasa',
      text: [
        'Open this link to sign in to Vinyasa:',
        link,
        `It works once, for ${MINUTES_VALID} minutes. If you did not ask for it, ignore this mail.`,
      ].join('\n\n'),
    });
  }

  async redeem(token: string): Promise<Identity | null> {
    const link = await this.#database.take(tables.emailLinks, {
      token_hash: hashOfToken(token),
      created_at: { above: this.#oldestValid() },
    });
    return link ? { method: 'email', subject: link.email, email: link.email, emailVerified: true, name: link.email } : null;
  }

  #oldestValid(): number {
    return Date.now() - MINUTES_VALID * 60_000;
  }
}
