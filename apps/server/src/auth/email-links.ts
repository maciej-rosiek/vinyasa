import { z } from 'zod';
import type { SendMail } from '../mail/index.ts';
import { readRow, write } from '../storage/index.ts';
import type { Database } from '../storage/index.ts';
import type { Identity } from './identity.ts';
import { hashOfToken, newToken } from './tokens.ts';

const MINUTES_VALID = 15;
const MAX_OPEN_LINKS = 5;

const countRow = z.object({ count: z.number() });
const linkRow = z.object({ email: z.string() });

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
    await write(this.#database, 'DELETE FROM email_links WHERE created_at < ?', this.#oldestValid());
    const open = await readRow(this.#database, countRow, 'SELECT count(*) AS count FROM email_links WHERE email = ?', email);
    if ((open?.count ?? 0) >= MAX_OPEN_LINKS) {
      return;
    }
    const token = newToken();
    const sql = 'INSERT INTO email_links (token_hash, email, created_at) VALUES (?, ?, ?)';
    await write(this.#database, sql, hashOfToken(token), email, Date.now());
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
    const sql = 'DELETE FROM email_links WHERE token_hash = ? AND created_at >= ? RETURNING email';
    const link = await readRow(this.#database, linkRow, sql, hashOfToken(token), this.#oldestValid());
    return link ? { method: 'email', subject: link.email, email: link.email, emailVerified: true, name: link.email } : null;
  }

  #oldestValid(): number {
    return Date.now() - MINUTES_VALID * 60_000;
  }
}
