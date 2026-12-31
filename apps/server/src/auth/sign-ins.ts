import { z } from 'zod';
import { readRow, readRows, write } from '../storage/index.ts';
import type { Database, SecretBox } from '../storage/index.ts';
import type { RedirectMethod } from './identity.ts';

const DAY_MS = 86_400_000;

const signInRow = z.object({ refresh_token: z.string().nullable(), signed_in_at: z.number(), active: z.number() });
const dueRow = z.object({ person_id: z.string(), method: z.string(), refresh_token: z.string() });

export class SignIns {
  readonly #database: Database;
  readonly #secrets: SecretBox;
  readonly #methods: ReadonlyMap<string, RedirectMethod>;
  readonly #days: number;

  constructor(database: Database, secrets: SecretBox, methods: ReadonlyMap<string, RedirectMethod>, days: number) {
    this.#database = database;
    this.#secrets = secrets;
    this.#methods = methods;
    this.#days = days;
  }

  async record(personId: string, method: string, refreshToken: string | undefined): Promise<void> {
    await write(
      this.#database,
      `INSERT INTO sign_ins (person_id, method, refresh_token, signed_in_at, checked_at, active) VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT (person_id) DO UPDATE SET
         method = CASE WHEN excluded.refresh_token IS NULL AND sign_ins.refresh_token IS NOT NULL THEN sign_ins.method ELSE excluded.method END,
         refresh_token = COALESCE(excluded.refresh_token, sign_ins.refresh_token),
         signed_in_at = excluded.signed_in_at, checked_at = excluded.checked_at, active = 1`,
      personId,
      method,
      refreshToken === undefined ? null : this.#secrets.seal(refreshToken),
      Date.now(),
      Date.now(),
    );
  }

  async recordIfUnknown(personId: string): Promise<void> {
    await write(
      this.#database,
      `INSERT INTO sign_ins (person_id, method, refresh_token, signed_in_at, checked_at, active) VALUES (?, 'session', NULL, ?, ?, 1)
       ON CONFLICT (person_id) DO NOTHING`,
      personId,
      Date.now(),
      Date.now(),
    );
  }

  async isActive(personId: string): Promise<boolean> {
    return (await this.#find(personId))?.active === 1;
  }

  async isRecent(personId: string): Promise<boolean> {
    const signIn = await this.#find(personId);
    return signIn !== undefined && (signIn.refresh_token !== null || signIn.signed_in_at > Date.now() - this.#days * DAY_MS);
  }

  async recheck(olderThanMs: number): Promise<string[]> {
    const due = await readRows(
      this.#database,
      dueRow,
      `SELECT person_id, method, refresh_token FROM sign_ins
       WHERE active = 1 AND refresh_token IS NOT NULL AND checked_at <= ?
         AND (EXISTS (SELECT 1 FROM sessions WHERE sessions.person_id = sign_ins.person_id AND sessions.expires_at > ?)
           OR EXISTS (SELECT 1 FROM agents WHERE agents.person_id = sign_ins.person_id AND agents.expires_at > ?))`,
      Date.now() - olderThanMs,
      Date.now(),
      Date.now(),
    );
    const ended: string[] = [];
    for (const { person_id: personId, method, refresh_token: sealed } of due) {
      if (!(await this.#isStillActive(personId, method, sealed))) {
        ended.push(personId);
      }
    }
    return ended;
  }

  async #isStillActive(personId: string, methodId: string, sealed: string): Promise<boolean> {
    try {
      const method = this.#methods.get(methodId);
      if (!method?.recheck) {
        await write(this.#database, 'UPDATE sign_ins SET refresh_token = NULL WHERE person_id = ?', personId);
        return true;
      }
      const answer = await method.recheck(this.#secrets.open(sealed));
      const sql = 'UPDATE sign_ins SET active = ?, refresh_token = ?, checked_at = ? WHERE person_id = ? AND refresh_token = ?';
      const next = answer.active ? this.#secrets.seal(answer.refreshToken) : null;
      const changed = await write(this.#database, sql, answer.active ? 1 : 0, next, Date.now(), personId, sealed);
      return answer.active || changed === 0;
    } catch (error) {
      console.warn(`the sign-in with ${methodId} could not be checked`, error);
      return true;
    }
  }

  #find(personId: string): Promise<z.infer<typeof signInRow> | undefined> {
    return readRow(this.#database, signInRow, 'SELECT refresh_token, signed_in_at, active FROM sign_ins WHERE person_id = ?', personId);
  }
}
