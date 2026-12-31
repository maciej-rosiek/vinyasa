import type { CheckState, PullRequestStage, Reviewer } from '@vinyasa/core';
import { STAGE_LABEL } from '@vinyasa/lists';
import { Check, CircleDashed, CircleSlash, MessageSquare, X } from 'lucide-react';

const STAGE_COLOR: Record<PullRequestStage, string> = {
  draft: 'text-ink-faint',
  inReview: 'text-added',
  changesRequested: 'text-attention',
  approved: 'text-added',
  merged: 'text-merged',
  closed: 'text-danger',
};

const STAGE_PATH: Record<PullRequestStage, string> = {
  draft: 'M12 6v.6M12 8.7v.6',
  inReview: 'M12 10V6.5A2.5 2.5 0 0 0 9.5 4H7.5M9.3 2.2 7.5 4l1.8 1.8',
  changesRequested: 'M12 10V6.5A2.5 2.5 0 0 0 9.5 4H7.5M9.3 2.2 7.5 4l1.8 1.8',
  approved: 'M9.2 4.2 11 6l3.2-3.4M12 10V8.4',
  merged: 'M4 6c0 3.6 2.4 6 6 6',
  closed: 'm10.4 2.6 3.2 3.2m0-3.2-3.2 3.2M12 10V8',
};

export function StageIcon({ stage, size = 14 }: { stage: PullRequestStage; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={STAGE_LABEL[stage]}
      className={`shrink-0 ${STAGE_COLOR[stage]}`}
    >
      <circle cx="4" cy="4" r="1.9" />
      <circle cx="4" cy="12" r="1.9" />
      <circle cx="12" cy="12" r="1.9" />
      <path d="M4 6v4" />
      <path d={STAGE_PATH[stage]} />
    </svg>
  );
}

const CHECK_LABEL: Record<CheckState | 'skipped', string> = {
  passing: 'Checks passed',
  failing: 'Checks failed',
  pending: 'Checks are running',
  skipped: 'Skipped',
};

export function CheckIcon({ state, size = 13 }: { state: CheckState | 'skipped'; size?: number }) {
  const props = { size, strokeWidth: 2.4, role: 'img', 'aria-label': CHECK_LABEL[state] };
  switch (state) {
    case 'passing':
      return <Check {...props} className="shrink-0 text-added" />;
    case 'failing':
      return <X {...props} className="shrink-0 text-danger" />;
    case 'pending':
      return <CircleDashed {...props} className="shrink-0 text-attention" />;
    case 'skipped':
      return <CircleSlash {...props} className="shrink-0 text-ink-faint" />;
  }
}

export function checksLabel(state: CheckState): string {
  return CHECK_LABEL[state];
}

export const OPINION_LABEL: Record<Reviewer['state'], string> = {
  requested: 'Review requested',
  approved: 'Approved',
  changesRequested: 'Requested changes',
  commented: 'Commented',
};

export function OpinionIcon({ state, size = 13 }: { state: Reviewer['state']; size?: number }) {
  const props = { size, strokeWidth: 2.4, role: 'img', 'aria-label': OPINION_LABEL[state] };
  switch (state) {
    case 'approved':
      return <Check {...props} className="shrink-0 text-added" />;
    case 'changesRequested':
      return <X {...props} className="shrink-0 text-attention" />;
    case 'commented':
      return <MessageSquare {...props} className="shrink-0 text-ink-faint" />;
    case 'requested':
      return <CircleDashed {...props} className="shrink-0 text-ink-faint" />;
  }
}
