import { Ellipsis, GitPullRequest, Unplug } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { Notice } from '../lists/task-screen.tsx';
import { api, useReplica } from '../replica/index.ts';
import { ScreenHeader } from '../shell/screen-header.tsx';
import { takeNotice } from '../sign-in/form.tsx';
import { Button, IconButton } from '../ui/button.tsx';
import { Menu } from '../ui/menu.tsx';
import { useScrollMemory } from '../ui/scroll-memory.ts';
import { useShortcuts } from '../ui/shortcuts.ts';
import { showToast } from '../ui/toasts.tsx';
import { useCodeAccount } from './code-account.ts';
import { forgetDetails } from './details.ts';
import { PullRequestRow } from './pull-request-row.tsx';
import { useReviewGroups } from './review-lists.ts';

const TABS = [
  ['mine', 'For you', '/reviews'],
  ['all', 'All open', '/reviews/all'],
] as const;

export function ReviewsPage({ tab }: { tab: 'mine' | 'all' }) {
  const { codeHost } = useReplica().session;
  const account = useCodeAccount();
  useEffect(() => {
    const problem = takeNotice();
    if (problem !== null) {
      showToast({ title: 'Your account was not connected', detail: problem });
    }
  }, []);
  if (!codeHost) {
    return <Notice message="Pull requests are not set up on this server." />;
  }
  return account ? <Reviews tab={tab} hostName={codeHost.name} login={account.login} /> : <Connect hostName={codeHost.name} />;
}

function Connect({ hostName }: { hostName: string }) {
  return (
    <>
      <ScreenHeader title="Reviews" />
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
        <GitPullRequest size={40} strokeWidth={1} className="text-ink-faint" />
        <h2 className="text-body font-semibold">See and review pull requests next to your issues</h2>
        <p className="max-w-md text-ink-muted">
          Connect your own {hostName} account. You see the repositories that this account can read, and everything you do there carries your
          name.
        </p>
        <a
          href="/api/code-host/connect"
          className="inline-flex h-8 items-center rounded-md bg-accent px-3.5 font-medium text-accent-ink hover:brightness-110"
        >
          Connect {hostName}
        </a>
      </div>
    </>
  );
}

function Reviews({ tab, hostName, login }: { tab: 'mine' | 'all'; hostName: string; login: string }) {
  const groups = useReviewGroups(tab);
  const [, navigate] = useLocation();
  const [menuAnchor, setMenuAnchor] = useState<Element | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useScrollMemory(listRef, `reviews/${tab}`);

  const move = (step: number) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-pull-request]') ?? [])];
    const index = rows.findIndex((row) => row === document.activeElement);
    rows[index < 0 ? 0 : index + step]?.focus();
  };
  useShortcuts({ j: () => move(1), k: () => move(-1), arrowdown: () => move(1), arrowup: () => move(-1) });

  async function disconnect(): Promise<void> {
    try {
      await api.disconnectCodeHost();
      forgetDetails();
    } catch {
      showToast({ title: `${hostName} was not disconnected` });
    }
  }

  return (
    <>
      <ScreenHeader
        title={
          <>
            <span>Reviews</span>
            <span className="ml-2 flex gap-1" role="tablist">
              {TABS.map(([value, label, path]) => (
                <Button
                  key={value}
                  variant="ghost"
                  role="tab"
                  aria-selected={value === tab}
                  aria-pressed={value === tab}
                  className="h-6 rounded-full px-2.5"
                  onClick={() => navigate(path)}
                >
                  {label}
                </Button>
              ))}
            </span>
          </>
        }
      >
        <IconButton label={`${hostName} account`} onClick={(event) => setMenuAnchor(event.currentTarget)}>
          <Ellipsis size={16} />
        </IconButton>
      </ScreenHeader>
      {menuAnchor && (
        <Menu
          isPlain
          anchor={menuAnchor}
          placement="bottom-end"
          options={[{ id: 'disconnect', label: `Disconnect ${login}`, icon: <Unplug size={14} /> }]}
          onChoose={() => void disconnect()}
          onClose={() => setMenuAnchor(null)}
        />
      )}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
        {groups.length === 0 && (
          <Notice
            message={tab === 'mine' ? 'Nothing waits for you.' : 'There are no open pull requests in the repositories you can see.'}
          />
        )}
        {groups.map(({ title, pullRequests }) => (
          <section key={title} aria-label={title}>
            <h2 className="sticky top-0 z-10 flex h-9 items-center gap-2 border-b border-line/60 bg-app px-4 font-medium">
              {title} <span className="font-normal text-ink-faint tabular-nums">{pullRequests.length}</span>
            </h2>
            {pullRequests.map((pullRequest) => (
              <PullRequestRow key={pullRequest.id} pullRequest={pullRequest} />
            ))}
          </section>
        ))}
      </div>
    </>
  );
}
