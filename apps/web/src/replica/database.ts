import type { RecordKind, RecordLine } from '@vinyasa/core';
import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { PendingCommand } from './store.ts';

const SCHEMA_VERSION = 1;
const WRITES_PER_TRANSACTION = 2_000;

interface ReplicaSchema extends DBSchema {
  records: { key: [RecordKind, string]; value: RecordLine };
  outbox: { key: number; value: PendingCommand };
  meta: { key: string; value: number };
}

export class ReplicaDatabase {
  readonly #database: IDBPDatabase<ReplicaSchema>;

  private constructor(database: IDBPDatabase<ReplicaSchema>) {
    this.#database = database;
  }

  static async open(name: string): Promise<ReplicaDatabase | null> {
    try {
      const database = await openDB<ReplicaSchema>(name, SCHEMA_VERSION, {
        upgrade(upgraded) {
          upgraded.createObjectStore('records', { keyPath: ['kind', 'id'] });
          upgraded.createObjectStore('outbox', { autoIncrement: true });
          upgraded.createObjectStore('meta');
        },
      });
      database.addEventListener('versionchange', () => database.close());
      return new ReplicaDatabase(database);
    } catch {
      return null;
    }
  }

  async readKind(kind: RecordKind): Promise<RecordLine[]> {
    return this.#database.getAll('records', IDBKeyRange.bound([kind, ''], [kind, '\uffff']));
  }

  async read(kind: RecordKind, id: string): Promise<RecordLine | undefined> {
    return this.#database.get('records', [kind, id]);
  }

  async cursor(): Promise<number> {
    return (await this.#database.get('meta', 'cursor')) ?? 0;
  }

  async write(lines: readonly RecordLine[], cursor: number | null): Promise<void> {
    for (let start = 0; start < lines.length; start += WRITES_PER_TRANSACTION) {
      const transaction = this.#database.transaction('records', 'readwrite', { durability: 'relaxed' });
      for (const line of lines.slice(start, start + WRITES_PER_TRANSACTION)) {
        void (line.data === null ? transaction.store.delete([line.kind, line.id]) : transaction.store.put(line));
      }
      await transaction.done;
    }
    if (cursor !== null) {
      await this.#database.put('meta', cursor, 'cursor');
    }
  }

  async readOutbox(): Promise<PendingCommand[]> {
    return this.#database.getAll('outbox');
  }

  async addToOutbox(commands: PendingCommand[]): Promise<void> {
    const transaction = this.#database.transaction('outbox', 'readwrite');
    commands.forEach((command) => void transaction.store.add(command));
    await transaction.done;
  }

  async removeFromOutbox(commandId: string): Promise<void> {
    const transaction = this.#database.transaction('outbox', 'readwrite');
    for await (const entry of transaction.store) {
      if (entry.value.id === commandId) {
        await entry.delete();
      }
    }
    await transaction.done;
  }
}
