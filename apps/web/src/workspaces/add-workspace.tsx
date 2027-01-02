import type { WorkspaceOverview } from '@vinyasa/core';
import { useState } from 'react';
import type { SubmitEvent } from 'react';
import { api } from '../replica/index.ts';
import { Field, TokenForm, WIDE } from '../sign-in/form.tsx';
import { Button } from '../ui/button.tsx';

const MAX_PREFIX = 5;

export interface AddWorkspaceProps {
  overview: WorkspaceOverview;
  isBusy: boolean;
  onAdd(work: () => Promise<void>): void;
}

export function AddWorkspace({ overview, isBusy, onAdd }: AddWorkspaceProps) {
  return (
    <>
      {overview.closed.map(({ key, name, provider }) => (
        <Button key={key} className={WIDE} disabled={isBusy} onClick={() => onAdd(() => api.openWorkspace(key))}>
          <span className="truncate">Open {name}</span>
          <span className="text-ink-faint">{provider.name}</span>
        </Button>
      ))}
      {overview.providers.map((provider) => (
        <div key={provider.id} className="flex flex-col gap-3">
          {provider.oauth && (
            <Button className={WIDE} onClick={() => location.assign(`/api/connect/${provider.id}`)}>
              Connect {provider.name}
            </Button>
          )}
          {provider.token && <TokenForm provider={provider} isBusy={isBusy} onSubmit={onAdd} />}
        </div>
      ))}
    </>
  );
}

export function NewWorkspaceForm({ isBusy, onAdd }: Omit<AddWorkspaceProps, 'overview'>) {
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState('');
  const create = (event: SubmitEvent) => {
    event.preventDefault();
    onAdd(async () => {
      await api.createWorkspace({ name, ...(prefix === '' ? {} : { prefix }) });
      history.replaceState(null, '', '/projects');
    });
  };
  return (
    <form onSubmit={create} className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Field label="Name of the workspace" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
        <span className="w-24 shrink-0">
          <Field
            label="Issue key"
            title={`Issues get the keys ${prefix === '' ? 'ABC' : prefix}-1, ${prefix === '' ? 'ABC' : prefix}-2 and so on. You cannot change this later`}
            maxLength={MAX_PREFIX}
            pattern="[A-Z][A-Z0-9]*"
            value={prefix}
            onChange={(event) => setPrefix(event.target.value.toUpperCase())}
          />
        </span>
      </div>
      <Button type="submit" variant="primary" className={WIDE} disabled={isBusy || name.trim() === ''}>
        Create workspace
      </Button>
    </form>
  );
}
