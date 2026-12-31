import { findOne, tables } from '../storage/index.ts';
import type { Database, RowOf, SecretBox } from '../storage/index.ts';
import type { RedirectMethod } from './identity.ts';

const DAY_MS = 86_400_000;

type SignIn = RowOf<typeof tables.signIns>;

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
    const signIn = signInOf(personId, method, refreshToken === undefined ? null : this.#secrets.seal(refreshToken));
    const renewed = ['signed_in_at', 'checked_at', 'active'] as const;
    await this.#database.upsert(
      tables.signIns,
      [signIn],
      signIn.refresh_token === null ? renewed : [...renewed, 'method', 'refresh_token'],
    );
  }

  async recordIfUnknown(personId: string): Promise<void> {
    await this.#database.upsert(tables.signIns, [signInOf(personId, 'session', null)], []);
  }

  async isActive(personId: string): Promise<boolean> {
    return (await this.#find(personId))?.active === 1;
  }

  async isRecent(personId: string): Promise<boolean> {
    const signIn = await this.#find(personId);
    return signIn !== undefined && (signIn.refresh_token !== null || signIn.signed_in_at > Date.now() - this.#days * DAY_MS);
  }

  async recheck(olderThanMs: number): Promise<string[]> {
    const due = await this.#database.find(tables.signIns, {
      active: 1,
      refresh_token: { not: null },
      checked_at: { below: Date.now() - olderThanMs + 1 },
    });
    const present = await this.#peopleWithAccess(due.map(({ person_id }) => person_id));
    const ended: string[] = [];
    for (const { person_id: personId, method, refresh_token: sealed } of due) {
      if (sealed !== null && present.has(personId) && !(await this.#isStillActive(personId, method, sealed))) {
        ended.push(personId);
      }
    }
    return ended;
  }

  async #peopleWithAccess(personIds: string[]): Promise<ReadonlySet<string>> {
    const unexpired = { person_id: { in: personIds }, expires_at: { above: Date.now() } };
    const sessions = await this.#database.find(tables.sessions, unexpired);
    const agents = await this.#database.find(tables.agents, unexpired);
    return new Set([...sessions, ...agents].map(({ person_id }) => person_id));
  }

  async #isStillActive(personId: string, methodId: string, sealed: string): Promise<boolean> {
    try {
      const method = this.#methods.get(methodId);
      if (!method?.recheck) {
        await this.#database.update(tables.signIns, { person_id: personId }, { refresh_token: null });
        return true;
      }
      const answer = await method.recheck(this.#secrets.open(sealed));
      const changed = await this.#database.update(
        tables.signIns,
        { person_id: personId, refresh_token: sealed },
        {
          active: answer.active ? 1 : 0,
          refresh_token: answer.active ? this.#secrets.seal(answer.refreshToken) : null,
          checked_at: Date.now(),
        },
      );
      return answer.active || changed === 0;
    } catch (error) {
      console.warn(`the sign-in with ${methodId} could not be checked`, error);
      return true;
    }
  }

  #find(personId: string): Promise<SignIn | undefined> {
    return findOne(this.#database, tables.signIns, { person_id: personId });
  }
}

function signInOf(personId: string, method: string, sealedToken: string | null): SignIn {
  return { person_id: personId, method, refresh_token: sealedToken, signed_in_at: Date.now(), checked_at: Date.now(), active: 1 };
}
