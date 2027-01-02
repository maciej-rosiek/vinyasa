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

  CREATE TABLE IF NOT EXISTS code_accounts (
    host TEXT NOT NULL,
    provider TEXT NOT NULL,
    user_id TEXT NOT NULL,
    profile TEXT NOT NULL,
    credentials TEXT NOT NULL,
    PRIMARY KEY (host, provider, user_id)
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

  CREATE TABLE IF NOT EXISTS open_workspaces (
    person_id TEXT NOT NULL REFERENCES people (id),
    provider TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    opened_at BIGINT NOT NULL,
    PRIMARY KEY (person_id, provider, workspace_id)
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people (id),
    expires_at BIGINT NOT NULL
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS sign_ins (
    person_id TEXT PRIMARY KEY REFERENCES people (id),
    method TEXT NOT NULL,
    refresh_token TEXT,
    signed_in_at BIGINT NOT NULL,
    checked_at BIGINT NOT NULL,
    active INTEGER NOT NULL
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS agent_apps (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    redirect_urls TEXT NOT NULL,
    used_at BIGINT NOT NULL
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS agent_requests (
    id_hash TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    expires_at BIGINT NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS agent_requests_by_end ON agent_requests (expires_at);

  CREATE TABLE IF NOT EXISTS connected_agents (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people (id),
    workspaces TEXT NOT NULL,
    kind TEXT NOT NULL,
    app_id TEXT,
    name TEXT NOT NULL,
    access TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    used_at BIGINT,
    expires_at BIGINT NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS connected_agents_by_person ON connected_agents (person_id);

  CREATE TABLE IF NOT EXISTS agent_tokens (
    token_hash TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    grant_data TEXT,
    expires_at BIGINT NOT NULL,
    used_at BIGINT
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS agent_tokens_by_agent ON agent_tokens (agent_id);

  CREATE TABLE IF NOT EXISTS agent_log (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    at BIGINT NOT NULL,
    action TEXT NOT NULL,
    object TEXT,
    task_id TEXT,
    task_title TEXT,
    problem TEXT
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS agent_log_by_time ON agent_log (at);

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

  CREATE TABLE IF NOT EXISTS repository_syncs (
    replica TEXT NOT NULL,
    repository_id TEXT NOT NULL,
    cursor TEXT NOT NULL,
    PRIMARY KEY (replica, repository_id)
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

  CREATE TABLE IF NOT EXISTS own_workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    last_number BIGINT NOT NULL,
    created_at BIGINT NOT NULL
  )${tableOptions};

  CREATE TABLE IF NOT EXISTS own_members (
    workspace_id TEXT NOT NULL,
    person_id TEXT NOT NULL,
    role TEXT NOT NULL,
    joined_at BIGINT NOT NULL,
    PRIMARY KEY (workspace_id, person_id)
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_members_by_person ON own_members (person_id);

  CREATE TABLE IF NOT EXISTS own_invitations (
    token_hash TEXT PRIMARY KEY,
    id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    invited_by TEXT NOT NULL,
    expires_at BIGINT NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_invitations_by_workspace ON own_invitations (workspace_id);

  CREATE TABLE IF NOT EXISTS own_projects (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    revision BIGINT NOT NULL,
    data TEXT NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_projects_by_workspace ON own_projects (workspace_id);

  CREATE TABLE IF NOT EXISTS own_labels (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_labels_by_workspace ON own_labels (workspace_id);

  CREATE TABLE IF NOT EXISTS own_tasks (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    number BIGINT NOT NULL,
    revision BIGINT NOT NULL,
    parent_id TEXT,
    assignee_id TEXT,
    is_loose INTEGER NOT NULL,
    is_deleted INTEGER NOT NULL,
    data TEXT NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_tasks_by_revision ON own_tasks (workspace_id, revision);
  CREATE INDEX IF NOT EXISTS own_tasks_by_parent ON own_tasks (parent_id);
  CREATE INDEX IF NOT EXISTS own_tasks_by_assignee ON own_tasks (workspace_id, assignee_id);
  CREATE INDEX IF NOT EXISTS own_loose_tasks ON own_tasks (workspace_id, is_loose);

  CREATE TABLE IF NOT EXISTS own_placements (
    task_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    PRIMARY KEY (task_id, project_id)
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_placements_by_project ON own_placements (project_id);

  CREATE TABLE IF NOT EXISTS own_blockers (
    task_id TEXT NOT NULL,
    blocker_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    PRIMARY KEY (task_id, blocker_id)
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_blockers_by_blocker ON own_blockers (blocker_id);

  CREATE TABLE IF NOT EXISTS own_activities (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    author_id TEXT NOT NULL,
    author_name TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    body TEXT NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_activities_by_task ON own_activities (task_id);

  CREATE TABLE IF NOT EXISTS own_files (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    created_at BIGINT NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_files_by_task ON own_files (task_id);

  CREATE TABLE IF NOT EXISTS own_notifications (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    person_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    is_read INTEGER NOT NULL
  )${tableOptions};
  CREATE INDEX IF NOT EXISTS own_notifications_by_person ON own_notifications (workspace_id, person_id, created_at);
  CREATE INDEX IF NOT EXISTS own_notifications_by_task ON own_notifications (task_id);
`;
}
