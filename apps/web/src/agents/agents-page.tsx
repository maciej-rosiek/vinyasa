import type { Agent, AgentLogEntry, AgentOverview } from '@vinyasa/core';
import { exactDate, timeAgo } from '@vinyasa/lists';
import { Bot, KeyRound } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { Notice } from '../lists/task-screen.tsx';
import { api, useReplica } from '../replica/index.ts';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { Button } from '../ui/button.tsx';
import { showToast } from '../ui/toasts.tsx';
import { ACCESS_LABEL } from './access-choice.tsx';
import { NewToken } from './new-token.tsx';
import { Block, Snippet, messageOf } from './parts.tsx';

export function AgentsPage() {
  const [overview, setOverview] = useState<AgentOverview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setOverview(await api.agents());
      setProblem(null);
    } catch (error) {
      setProblem(messageOf(error));
    }
  }, []);
  useEffect(() => void load(), [load]);

  async function disconnect({ id, name }: Agent): Promise<void> {
    try {
      await api.disconnectAgent(id);
      showToast({ title: `${name} is disconnected` });
    } catch (error) {
      showToast({ title: `${name} was not disconnected`, detail: messageOf(error) });
    }
    await load();
  }

  return (
    <>
      <ScreenHeader title="Connected agents" />
      {overview === null ? (
        problem !== null && <Notice message={problem} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-3xl flex-col gap-9 px-6 py-8">
            <Connecting overview={overview} />
            <Block title={overview.isAdmin ? 'Agents of everybody' : 'Your agents'}>
              {overview.agents.length === 0 && <Empty>No agent is connected.</Empty>}
              <ul aria-label="Agents">
                {overview.agents.map((agent) => (
                  <AgentRow key={agent.id} agent={agent} onDisconnect={() => void disconnect(agent)} />
                ))}
              </ul>
            </Block>
            {overview.acceptsTokens && <NewToken onCreated={load} />}
            <Block title="What agents changed">
              {overview.log.length === 0 && <Empty>Nothing yet.</Empty>}
              <ul aria-label="Changes by agents">
                {overview.log.map((entry) => (
                  <LogRow key={entry.id} entry={entry} />
                ))}
              </ul>
            </Block>
          </div>
        </div>
      )}
    </>
  );
}

function Connecting({ overview: { url, acceptsApps } }: { overview: AgentOverview }) {
  const command = `claude mcp add --transport http vinyasa ${url}`;
  return (
    <Block title="Connect a coding agent">
      <p className="text-ink-muted">
        Agents can find, create, change and reorder issues here, with your access and under your name. Add this address as an MCP server
        {acceptsApps ? ', and the agent opens a page where you approve it.' : ', with a token from below as the bearer token.'}
      </p>
      <Snippet label="Address" text={url} />
      <Snippet label="For example in Claude Code" text={acceptsApps ? command : `${command} --header "Authorization: Bearer <token>"`} />
    </Block>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-ink-faint">{children}</p>;
}

function AgentRow({ agent, onDisconnect }: { agent: Agent; onDisconnect(): void }) {
  const { name, kind, access, workspaces, person, isOwn, usedAt, expiresAt } = agent;
  const { session } = useReplica();
  const facts = [
    ACCESS_LABEL[access],
    ...session.workspaces.filter(({ key }) => session.workspaces.length > 1 && workspaces.includes(key)).map((workspace) => workspace.name),
    ...(isOwn ? [] : [person.name || person.email]),
    usedAt === null ? 'not used yet' : `last used ${agoOf(usedAt)}`,
    ...(kind === 'token' ? [`ends on ${exactDate(new Date(expiresAt).toISOString())}`] : []),
  ];
  return (
    <li className="flex items-center gap-3 border-b border-line/60 py-2.5">
      <span className="shrink-0 text-ink-faint">{kind === 'app' ? <Bot size={16} /> : <KeyRound size={16} />}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="block truncate text-ink-muted">{facts.join(' · ')}</span>
      </span>
      <Button aria-label={`Disconnect ${name}`} onClick={onDisconnect}>
        Disconnect
      </Button>
    </li>
  );
}

function LogRow({ entry }: { entry: AgentLogEntry }) {
  const { at, agentName, personName, isOwn, action, taskId, taskTitle, problem } = entry;
  return (
    <li className="flex items-baseline gap-3 border-b border-line/60 py-2">
      <span className="min-w-0 flex-1 break-words">
        <span className="font-medium">{agentName}</span>
        {!isOwn && <span className="text-ink-muted"> for {personName}</span>} <span className="text-ink-muted">{action}</span>
        {taskId !== null && (
          <>
            {': '}
            <Link href={`/issue/${taskId}`} className="hover:text-accent">
              {taskTitle ?? 'an issue'}
            </Link>
          </>
        )}
        {problem !== null && <span className="block text-danger">{problem}</span>}
      </span>
      <time className="shrink-0 text-mini text-ink-faint" title={exactDate(new Date(at).toISOString())}>
        {timeAgo(new Date(at).toISOString())}
      </time>
    </li>
  );
}

function agoOf(at: number): string {
  const ago = timeAgo(new Date(at).toISOString());
  return /^\d+[mhd]$/.test(ago) ? `${ago} ago` : ago;
}
