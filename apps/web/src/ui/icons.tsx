import type { Priority, StatusKind } from '@vinyasa/core';

const STATUS_COLOR: Record<StatusKind, string> = {
  triage: '#f2994a',
  backlog: '#8a8f98',
  unstarted: '#8f949e',
  started: '#e0b13f',
  completed: '#5b62d6',
  canceled: '#8a8f98',
};

export const STATUS_KIND_LABEL: Record<StatusKind, string> = {
  triage: 'Triage',
  backlog: 'Backlog',
  unstarted: 'Todo',
  started: 'In progress',
  completed: 'Done',
  canceled: 'Canceled',
};

export function StatusIcon({ kind, progress = 0.5, size = 14 }: { kind: StatusKind; progress?: number; size?: number }) {
  const color = STATUS_COLOR[kind];
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" className="shrink-0" aria-hidden="true">
      {kind === 'completed' || kind === 'canceled' || kind === 'triage' ? (
        <>
          <circle cx="7" cy="7" r="7" fill={color} />
          {kind === 'completed' && (
            <path d="M4 7.2 6.1 9.3 10.1 5" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          )}
          {kind === 'canceled' && <path d="m4.8 4.8 4.4 4.4m0-4.4L4.8 9.2" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />}
          {kind === 'triage' && (
            <path d="M4 7h6M8 5l2 2-2 2" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </>
      ) : (
        <>
          <circle cx="7" cy="7" r="6" stroke={color} strokeWidth="1.5" strokeDasharray={kind === 'backlog' ? '1.4 1.74' : undefined} />
          {kind === 'started' && (
            <circle
              cx="7"
              cy="7"
              r="2"
              stroke={color}
              strokeWidth="4"
              strokeDasharray={`${progress * 12.566} 12.566`}
              transform="rotate(-90 7 7)"
            />
          )}
        </>
      )}
    </svg>
  );
}

export const PRIORITY_LABEL: Record<Priority, string> = { 0: 'No priority', 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'Low' };

export function PriorityIcon({ priority, size = 16 }: { priority: Priority; size?: number }) {
  if (priority === 1) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" className="shrink-0" aria-hidden="true">
        <rect x="1" y="1" width="14" height="14" rx="3.5" fill="#f2784b" />
        <path d="M8 4.2v4.6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="8" cy="11.6" r="1.1" fill="#fff" />
      </svg>
    );
  }
  if (priority === 0) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" className="shrink-0 text-ink-faint" fill="currentColor" aria-hidden="true">
        <rect x="2" y="7.25" width="3" height="1.5" rx="0.5" />
        <rect x="6.5" y="7.25" width="3" height="1.5" rx="0.5" />
        <rect x="11" y="7.25" width="3" height="1.5" rx="0.5" />
      </svg>
    );
  }
  const filled = 5 - priority;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className="shrink-0 text-ink-muted" fill="currentColor" aria-hidden="true">
      <rect x="2" y="9" width="3" height="5" rx="1" opacity={filled >= 1 ? 1 : 0.35} />
      <rect x="6.5" y="5.5" width="3" height="8.5" rx="1" opacity={filled >= 2 ? 1 : 0.35} />
      <rect x="11" y="2" width="3" height="12" rx="1" opacity={filled >= 3 ? 1 : 0.35} />
    </svg>
  );
}

export function Logo({ size = 20 }: { size?: number }) {
  return <img src="/icon.svg" width={size} height={size} alt="" className="shrink-0" />;
}
