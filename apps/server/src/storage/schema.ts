export function schema({ tableOptions }: { tableOptions: string }): string {
  return `
  CREATE TABLE IF NOT EXISTS accounts (
    provider TEXT NOT NULL,
    user_id TEXT NOT NULL,
    profile TEXT NOT NULL,
    credentials TEXT NOT NULL,
    active INTEGER NOT NULL,
    PRIMARY KEY (provider, user_id)
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    email_verified INTEGER NOT NULL,
    name TEXT NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS people_by_email ON people (email);

  CREATE TABLE IF NOT EXISTS identities (
    method TEXT NOT NULL,
    subject TEXT NOT NULL,
    person_id TEXT NOT NULL REFERENCES people (id),
    PRIMARY KEY (method, subject)
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS connections (
    person_id TEXT NOT NULL REFERENCES people (id),
    provider TEXT NOT NULL,
    user_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    PRIMARY KEY (person_id, provider)
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people (id),
    provider TEXT,
    expires_at BIGINT NOT NULL
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS email_links (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    created_at BIGINT NOT NULL
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS revisions (
    replica TEXT PRIMARY KEY,
    value BIGINT NOT NULL
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS records (
    replica TEXT NOT NULL,
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    revision BIGINT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (replica, kind, id)
  );

  CREATE TABLE IF NOT EXISTS entries (
    replica TEXT NOT NULL,
    scope TEXT NOT NULL,
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    revision BIGINT NOT NULL,
    active INTEGER NOT NULL,
    PRIMARY KEY (replica, scope, kind, id)
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS entries_by_revision ON entries (replica, scope, revision);
  DROP INDEX IF EXISTS entries_by_record;
  CREATE INDEX IF NOT EXISTS active_entries_by_record ON entries (replica, kind, id, active);

  CREATE TABLE IF NOT EXISTS grants (
    replica TEXT NOT NULL,
    user_id TEXT NOT NULL,
    scope TEXT NOT NULL,
    revision BIGINT NOT NULL,
    active INTEGER NOT NULL,
    PRIMARY KEY (replica, user_id, scope)
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS project_syncs (
    replica TEXT NOT NULL,
    project_id TEXT NOT NULL,
    cursor TEXT NOT NULL,
    synced_by TEXT NOT NULL,
    webhook_key TEXT,
    webhook_secret TEXT,
    PRIMARY KEY (replica, project_id)
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS project_settings (
    replica TEXT NOT NULL,
    project_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (replica, project_id, key)
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS command_outcomes (
    replica TEXT NOT NULL,
    user_id TEXT NOT NULL,
    command_id TEXT NOT NULL,
    created_id TEXT,
    temporary_id TEXT,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (replica, user_id, command_id)
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS outcomes_by_temporary_id ON command_outcomes (replica, user_id, temporary_id);
`;
}
