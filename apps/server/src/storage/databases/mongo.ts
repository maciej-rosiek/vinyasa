import { MongoClient } from 'mongodb';
import type { ClientSession, Db, Document, IndexSpecification } from 'mongodb';
import { z } from 'zod';
import { conditionsIn, findOne } from '../database.ts';
import type { ChangedRecord, Changes, Condition, DatabaseKind, Filter, Queries } from '../database.ts';
import { serialQueue } from '../serial-queue.ts';
import { tables } from '../tables.ts';
import type { Row, RowOf, Table } from '../tables.ts';

const DEFAULT_NAME = 'vinyasa';
const IDS_PER_READ = 1_000;
const ROWS_PER_BATCH = 10_000;

const TRANSACTION = { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' } as const;

const INDEXES: [{ name: string }, IndexSpecification][] = [
  [tables.people, ['email']],
  [tables.agentRequests, ['expires_at']],
  [tables.agents, ['person_id']],
  [tables.agentTokens, ['agent_id']],
  [tables.agentLog, ['at']],
  [tables.entries, ['replica', 'scope', 'revision']],
  [tables.entries, ['replica', 'kind', 'id', 'active', 'scope']],
  [tables.projectSyncs, ['webhook_key']],
  [tables.commandOutcomes, ['replica', 'user_id', 'temporary_id']],
  [tables.ownMembers, ['person_id']],
  [tables.ownInvitations, ['workspace_id']],
  [tables.ownProjects, ['workspace_id']],
  [tables.ownLabels, ['workspace_id']],
  [tables.ownTasks, ['workspace_id', 'revision']],
  [tables.ownTasks, ['parent_id']],
  [tables.ownTasks, ['workspace_id', 'assignee_id']],
  [tables.ownTasks, ['workspace_id', 'is_loose']],
  [tables.ownPlacements, ['project_id']],
  [tables.ownBlockers, ['blocker_id']],
  [tables.ownActivities, ['task_id']],
  [tables.ownFiles, ['task_id']],
  [tables.ownNotifications, ['workspace_id', 'person_id', 'created_at']],
  [tables.ownNotifications, ['task_id']],
];

const scopedIdRow = z.object({ id: z.string(), scope: z.string() });

type Entry = RowOf<typeof tables.entries>;

export const mongo: DatabaseKind = {
  schemes: ['mongodb', 'mongodb+srv'],
  async open(url) {
    const client = new MongoClient(url, {
      readConcern: { level: 'majority' },
      writeConcern: { w: 'majority' },
      readPreference: 'primary',
      ignoreUndefined: false,
    });
    const database = client.db(namesDatabase(url) ? undefined : DEFAULT_NAME);
    try {
      await requireTransactions(database);
      await createIndexes(database);
    } catch (error) {
      await client.close();
      throw error;
    }
    const oneAtATime = serialQueue();
    const inTransaction = <T>(work: (queries: Queries) => Promise<T>) =>
      client.withSession((session) => session.withTransaction(() => work(queriesOf(database, session)), TRANSACTION));
    return {
      ...queriesOf(database),
      changesSince: (replicaId, userId, cursor) => inTransaction((queries) => changesSince(queries, replicaId, userId, cursor)),
      transaction: (work) => oneAtATime(() => inTransaction(work)),
      close: () => client.close(),
    };
  },
};

function namesDatabase(url: string): boolean {
  return /^[^/]+\/\/[^/]+\/[^?]/.test(url);
}

async function requireTransactions(database: Db): Promise<void> {
  const server = await database.command({ hello: 1 });
  if (server['setName'] === undefined && server['msg'] !== 'isdbgrid') {
    throw new Error('MongoDB must run as a replica set, Vinyasa needs its transactions. One member is enough');
  }
}

async function createIndexes(database: Db): Promise<void> {
  await Promise.all(Object.values(tables).map(({ name, key }) => database.collection(name).createIndex([...key], { unique: true })));
  await Promise.all(INDEXES.map(([{ name }, columns]) => database.collection(name).createIndex(columns)));
}

function queriesOf(database: Db, session?: ClientSession): Queries {
  const documentsOf = <R extends Row>({ name }: Table<R>) => database.collection(name);
  return {
    async find(table, filter, { orderBy, descending = false, limit = 0 } = {}) {
      const documents = await documentsOf(table)
        .find(matching(filter), {
          session,
          limit,
          batchSize: ROWS_PER_BATCH,
          projection: { _id: 0 },
          ...(orderBy === undefined ? {} : { sort: { [orderBy]: descending ? -1 : 1 } }),
        })
        .toArray();
      return documents.map((document) => table.row.parse(document));
    },
    count: (table, filter) => documentsOf(table).countDocuments(matching(filter), { session }),
    async insert(table, row) {
      await documentsOf(table).insertOne({ ...row }, { session });
    },
    async upsert(table, rows, updatedColumns) {
      if (rows.length === 0) {
        return;
      }
      await documentsOf(table).bulkWrite(
        rows.map((row) => {
          const keptColumns = Object.keys(row).filter((column) => !table.key.includes(column) && !updatedColumns.includes(column));
          return {
            updateOne: {
              filter: pick(row, table.key),
              update: { $set: pick(row, updatedColumns), $setOnInsert: pick(row, keptColumns) },
              upsert: true,
            },
          };
        }),
        { session, ordered: false },
      );
    },
    async update(table, filter, values) {
      return (await documentsOf(table).updateMany(matching(filter), { $set: { ...values } }, { session })).matchedCount;
    },
    async remove(table, filter) {
      return (await documentsOf(table).deleteMany(matching(filter), { session })).deletedCount;
    },
    async take(table, filter) {
      const document = await documentsOf(table).findOneAndDelete(matching(filter), { session });
      return document === null ? undefined : table.row.parse(document);
    },
    async scopesOf(replica, kind, ids) {
      const documents = await documentsOf(tables.entries)
        .find(matching<Entry>({ replica, kind, id: { in: ids }, active: 1 }), {
          session,
          batchSize: ROWS_PER_BATCH,
          projection: { _id: 0, id: 1, scope: 1 },
        })
        .toArray();
      return documents.map((document) => scopedIdRow.parse(document));
    },
    async nextRevision(replicaId) {
      const document = await documentsOf(tables.revisions).findOneAndUpdate(
        { replica: replicaId },
        { $inc: { value: 1 } },
        { session, returnDocument: 'after' },
      );
      return tables.revisions.row.parse(document).value;
    },
  };
}

async function changesSince(queries: Queries, replica: string, userId: string, cursor: number): Promise<Changes> {
  const current = await findOne(queries, tables.revisions, { replica });
  const grants = await queries.find(tables.grants, { replica, user_id: userId });
  const { fresh = [], known = [] } = Object.groupBy(grants, ({ revision }) => (revision > cursor ? 'fresh' : 'known'));
  const entries = [
    ...(await queries.find(tables.entries, { replica, scope: { in: fresh.map(({ scope }) => scope) } })),
    ...(await queries.find(tables.entries, { replica, scope: { in: known.map(({ scope }) => scope) }, revision: { above: cursor } })),
  ];
  const visibleScopes = new Set(grants.filter(({ active }) => active === 1).map(({ scope }) => scope));
  const records: ChangedRecord[] = [];
  for (const [kind, ofKind] of Map.groupBy(entries, (entry) => entry.kind)) {
    const revisions = newestRevisions(ofKind);
    const ids = [...revisions.keys()];
    for (let start = 0; start < ids.length; start += IDS_PER_READ) {
      const batch = ids.slice(start, start + IDS_PER_READ);
      const scopedIds = await queries.scopesOf(replica, kind, batch);
      const visibleIds = new Set(scopedIds.filter(({ scope }) => visibleScopes.has(scope)).map(({ id }) => id));
      const stored = await queries.find(tables.records, { replica, kind, id: { in: batch } });
      const recordsById = new Map(stored.map((record) => [record.id, record]));
      for (const id of batch) {
        const record = recordsById.get(id);
        records.push({
          kind,
          id,
          revision: record?.revision ?? revisions.get(id) ?? 0,
          data: record && visibleIds.has(id) ? record.data : null,
        });
      }
    }
  }
  return { revision: current?.value ?? 0, records };
}

function newestRevisions(entries: readonly Entry[]): Map<string, number> {
  const revisions = new Map<string, number>();
  entries.forEach(({ id, revision }) => revisions.set(id, Math.max(revision, revisions.get(id) ?? 0)));
  return revisions;
}

function matching<R extends Row>(filter: Filter<R>): Document {
  return Object.fromEntries(conditionsIn(filter).map(([column, condition]) => [column, operatorOf(condition)]));
}

function operatorOf(condition: Condition): Document {
  if (condition === null || typeof condition !== 'object') {
    return { $eq: condition };
  }
  if ('in' in condition) {
    return { $in: condition.in };
  }
  if ('notIn' in condition) {
    return { $nin: condition.notIn };
  }
  if ('above' in condition) {
    return { $gt: condition.above };
  }
  if ('below' in condition) {
    return { $lt: condition.below };
  }
  return { $ne: null };
}

function pick<R extends Row>(row: R, columns: readonly (keyof R & string)[]): Document {
  return Object.fromEntries(columns.map((column) => [column, row[column]]));
}
