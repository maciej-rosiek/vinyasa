import type { Label, OpenWorkspace, WorkspaceDetails, WorkspaceMember, WorkspaceRole } from '@vinyasa/core';
import { PROJECT_COLORS, WORKSPACE_ROLES } from '@vinyasa/core';
import { byName, exactDate } from '@vinyasa/lists';
import { Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { SubmitEvent } from 'react';
import { useLocation } from 'wouter';
import { Block, Snippet, messageOf } from '../agents/parts.tsx';
import { Notice } from '../lists/task-screen.tsx';
import { api, useQuery, useReplica } from '../replica/index.ts';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { useActions } from '../tasks/actions.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { ColorChoice } from '../ui/color-choice.tsx';
import { ConfirmButton } from '../ui/confirm-button.tsx';
import { Select } from '../ui/select.tsx';
import { SavedField, TEXT_FIELD } from '../ui/text-field.tsx';
import { showToast } from '../ui/toasts.tsx';
import { managesWorkspace } from './built-in.ts';

const ROLE_LABEL: Record<WorkspaceRole, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };

type Change = (title: string, work: () => Promise<unknown>) => Promise<void>;

export function WorkspaceSettingsPage({ workspaceKey, onSessionChanged }: { workspaceKey: string; onSessionChanged(): Promise<void> }) {
  const { session } = useReplica();
  const [, navigate] = useLocation();
  const [details, setDetails] = useState<WorkspaceDetails | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setDetails(await api.workspace(workspaceKey));
      setProblem(null);
    } catch (error) {
      setProblem(messageOf(error));
    }
  }, [workspaceKey]);
  const people = useQuery(['user'], (store) => store.allIn(workspaceKey, 'user'), [workspaceKey]);
  useEffect(() => void load(), [load, session, people]);

  const change: Change = async (title, work) => {
    try {
      await work();
    } catch (error) {
      showToast({ title, detail: messageOf(error) });
    }
    await load();
  };
  const leave = async (title: string, work: () => Promise<void>) => {
    try {
      await work();
      navigate('/workspaces');
      await onSessionChanged();
    } catch (error) {
      showToast({ title, detail: messageOf(error) });
    }
  };

  const workspace = session.workspaces.find(({ key }) => key === workspaceKey);
  if (!workspace || (details === null && problem !== null)) {
    return <Notice message={problem ?? 'This workspace is not open.'} />;
  }
  return (
    <>
      <ScreenHeader title={`Settings of ${workspace.name}`} />
      {details && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-3xl flex-col gap-9 px-6 py-8">
            <Block title="Name">
              <SavedField
                label="Name of the workspace"
                value={details.name}
                maxLength={100}
                disabled={!managesWorkspace(details)}
                className="w-72"
                onSave={(name) => void change('The name was not saved', () => api.renameWorkspace(workspaceKey, name))}
              />
              <p className="mt-2 text-ink-faint">
                The keys of the issues start with {details.prefix}-. The start cannot change, so links and keys stay correct.
              </p>
            </Block>
            <People workspace={workspace} details={details} onChange={change} />
            {managesWorkspace(details) && <Invitations workspaceKey={workspaceKey} details={details} onChange={change} />}
            <Labels workspace={workspace} />
            <Block title={details.role === 'owner' ? 'Delete' : 'Leave'}>
              {details.role === 'owner' ? (
                <ConfirmButton
                  label="Delete workspace"
                  question={`Delete ${details.name} with all its projects, issues and files, for everybody?`}
                  onConfirm={() => void leave('The workspace was not deleted', () => api.deleteWorkspace(workspaceKey))}
                />
              ) : (
                <ConfirmButton
                  label="Leave workspace"
                  question="You need a new invitation to come back."
                  onConfirm={() => void leave('You did not leave', () => api.removeMember(workspaceKey, session.person.id))}
                />
              )}
            </Block>
          </div>
        </div>
      )}
    </>
  );
}

function People({ workspace, details, onChange }: { workspace: OpenWorkspace; details: WorkspaceDetails; onChange: Change }) {
  return (
    <Block title="People">
      <ul aria-label="People">
        {details.members.map((member) => (
          <PersonRow
            key={member.personId}
            member={member}
            ownRole={details.role}
            isMe={member.personId === workspace.userId}
            onRole={(role) =>
              void onChange('The role was not changed', () => api.changeRole(workspace.key, { personId: member.personId, role }))
            }
            onRemove={() => void onChange(`${member.name} was not removed`, () => api.removeMember(workspace.key, member.personId))}
          />
        ))}
      </ul>
    </Block>
  );
}

function PersonRow(props: {
  member: WorkspaceMember;
  ownRole: WorkspaceRole;
  isMe: boolean;
  onRole(role: WorkspaceRole): void;
  onRemove(): void;
}) {
  const { member, ownRole, isMe, onRole, onRemove } = props;
  const { name, email, role } = member;
  const canChangeRole = ownRole === 'owner' && !isMe;
  const canRemove = canChangeRole || (ownRole === 'admin' && role === 'member');
  const [isHandingOver, setHandingOver] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-line/60 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">
          {name}
          {isMe && <span className="font-normal text-ink-faint"> (you)</span>}
        </span>
        <span className="block truncate text-ink-muted">{email}</span>
      </span>
      {isHandingOver ? (
        <span className="flex items-center gap-2">
          <span className="text-ink-muted">Hand the workspace over? You become an admin.</span>
          <Button onClick={() => onRole('owner')}>Hand over</Button>
          <Button variant="ghost" onClick={() => setHandingOver(false)}>
            Cancel
          </Button>
        </span>
      ) : canChangeRole ? (
        <Select
          label={`Role of ${name}`}
          value={role}
          choices={WORKSPACE_ROLES.map((value) => ({ value, label: ROLE_LABEL[value] }))}
          onChange={(value) => (value === 'owner' ? setHandingOver(true) : value !== role && onRole(value))}
        />
      ) : (
        <span className="px-2 text-ink-muted">{ROLE_LABEL[role]}</span>
      )}
      {canRemove && !isHandingOver && (
        <ConfirmButton label="Remove" question={`Remove ${name}? The issues stay, without an assignee.`} onConfirm={onRemove} />
      )}
    </li>
  );
}

function Invitations({ workspaceKey, details, onChange }: { workspaceKey: string; details: WorkspaceDetails; onChange: Change }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>('member');
  const [sent, setSent] = useState<{ email: string; link: string; mailed: boolean } | null>(null);
  const invite = (event: SubmitEvent) => {
    event.preventDefault();
    void onChange('The invitation was not created', async () => {
      const answer = await api.invite(workspaceKey, { email: email.trim(), role });
      setSent({ email: email.trim(), ...answer });
      setEmail('');
    });
  };
  return (
    <Block title="Invite people">
      <form onSubmit={invite} className="flex flex-wrap items-center gap-2">
        <input
          type="email"
          aria-label="Email address to invite"
          placeholder="Email address"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={`${TEXT_FIELD} min-w-52 flex-1`}
        />
        <Select<'admin' | 'member'>
          label="Role"
          value={role}
          choices={[
            { value: 'member', label: 'Member' },
            ...(details.role === 'owner' ? [{ value: 'admin' as const, label: 'Admin' }] : []),
          ]}
          onChange={setRole}
        />
        <Button type="submit" className="h-8" disabled={email.trim() === ''}>
          Invite
        </Button>
      </form>
      {sent && (
        <Snippet
          label={
            sent.mailed
              ? `The invitation is on its way to ${sent.email}. The same link, in case the mail does not arrive`
              : `This server sends no mail. Give this link to ${sent.email}. It is not shown again`
          }
          text={sent.link}
        />
      )}
      {details.invitations.length > 0 && (
        <ul aria-label="Open invitations" className="mt-3">
          {details.invitations.map((invitation) => (
            <li key={invitation.id} className="flex items-center gap-3 border-b border-line/60 py-2">
              <span className="min-w-0 flex-1 truncate">
                {invitation.email}
                <span className="text-ink-faint">
                  {' · '}
                  {ROLE_LABEL[invitation.role]} · until {exactDate(new Date(invitation.expiresAt).toISOString())}
                </span>
              </span>
              <Button
                variant="ghost"
                aria-label={`Take back the invitation of ${invitation.email}`}
                onClick={() => void onChange('The invitation stays', () => api.takeInvitationBack(workspaceKey, invitation))}
              >
                Take back
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

function Labels({ workspace }: { workspace: OpenWorkspace }) {
  const actions = useActions();
  const labels = useQuery(['label'], (store) => store.allIn(workspace.key, 'label').toSorted(byName), [workspace.key]);
  const [name, setName] = useState('');
  const add = (event: SubmitEvent) => {
    event.preventDefault();
    const color = PROJECT_COLORS[labels.length % PROJECT_COLORS.length] ?? PROJECT_COLORS[0];
    actions.saveLabel(workspace.key, { id: crypto.randomUUID(), name: name.trim(), color });
    setName('');
  };
  return (
    <Block title="Labels">
      <ul aria-label="Labels">
        {labels.map((label) => (
          <LabelRow
            key={label.id}
            label={label}
            onSave={(changed) => actions.saveLabel(workspace.key, changed)}
            onDelete={() => actions.deleteLabel(label.id)}
          />
        ))}
      </ul>
      <form onSubmit={add} className="mt-2 flex items-center gap-2">
        <input
          aria-label="Name of the new label"
          placeholder="New label"
          maxLength={200}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={`${TEXT_FIELD} w-60`}
        />
        <Button type="submit" className="h-8" disabled={name.trim() === ''}>
          <Plus size={13} /> Add label
        </Button>
      </form>
    </Block>
  );
}

function LabelRow({ label, onSave, onDelete }: { label: Label; onSave(label: Label): void; onDelete(): void }) {
  const [isDeleting, setDeleting] = useState(false);
  return (
    <li className="flex items-center gap-2 border-b border-line/60 py-1.5">
      <ColorChoice label={`Color of ${label.name}`} value={label.color} onChange={(color) => onSave({ ...label, color })} />
      <SavedField label={`Name of ${label.name}`} value={label.name} className="w-60" onSave={(name) => onSave({ ...label, name })} />
      <span className="flex-1" />
      {isDeleting ? (
        <>
          <span className="text-ink-muted">Take it off all issues?</span>
          <Button className="text-danger!" onClick={onDelete}>
            Delete label
          </Button>
          <Button variant="ghost" onClick={() => setDeleting(false)}>
            Cancel
          </Button>
        </>
      ) : (
        <IconButton label={`Delete ${label.name}`} onClick={() => setDeleting(true)}>
          <Trash2 size={14} />
        </IconButton>
      )}
    </li>
  );
}
