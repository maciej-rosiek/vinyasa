import type { AgentAccess } from '@vinyasa/core';
import { useState } from 'react';
import type { SubmitEvent } from 'react';
import { api, useReplica } from '../replica/index.ts';
import { Button } from '../ui/button.tsx';
import { Select } from '../ui/select.tsx';
import { showToast } from '../ui/toasts.tsx';
import { ACCESS_LABEL } from './access-choice.tsx';
import { Block, Snippet, messageOf } from './parts.tsx';
import { WorkspaceChoice } from './workspace-choice.tsx';

type Days = '7' | '30' | '90';

const DAYS: { value: Days; label: string }[] = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
];
const ACCESS: { value: AgentAccess; label: string }[] = [
  { value: 'read', label: ACCESS_LABEL.read },
  { value: 'write', label: ACCESS_LABEL.write },
];

export function NewToken({ onCreated }: { onCreated(): Promise<void> }) {
  const [name, setName] = useState('');
  const [access, setAccess] = useState<AgentAccess>('read');
  const [days, setDays] = useState<Days>('30');
  const { session } = useReplica();
  const [workspaces, setWorkspaces] = useState(() => session.workspaces.map(({ key }) => key));
  const [token, setToken] = useState<string | null>(null);

  async function create(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    try {
      const created = await api.createAgentToken({ name, access, days: Number(days), workspaces });
      setToken(created.token);
      setName('');
      await onCreated();
    } catch (error) {
      showToast({ title: 'The token was not created', detail: messageOf(error) });
    }
  }

  return (
    <Block title="Access tokens">
      <p className="text-ink-muted">
        For scripts and for agents that cannot open a page to ask you. Whoever has the token has your access, until it ends.
      </p>
      <form onSubmit={(event) => void create(event)} className="mt-3 flex flex-wrap items-center gap-2">
        <input
          aria-label="Name of the token"
          placeholder="What is it for?"
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-8 min-w-40 flex-1 rounded-md border border-line-strong bg-raised px-2.5 placeholder:text-ink-faint focus:border-accent"
        />
        <Select<AgentAccess> label="Access" value={access} choices={ACCESS} onChange={setAccess} />
        <Select<Days> label="Ends after" value={days} choices={DAYS} onChange={setDays} />
        <Button type="submit" className="h-8" disabled={name.trim() === '' || workspaces.length === 0}>
          Create token
        </Button>
        {session.workspaces.length > 1 && (
          <div className="w-full">
            <WorkspaceChoice workspaces={session.workspaces} chosen={workspaces} onChange={setWorkspaces} />
          </div>
        )}
      </form>
      {token !== null && <Snippet label="Copy the token now. It is not shown again" text={token} />}
    </Block>
  );
}
