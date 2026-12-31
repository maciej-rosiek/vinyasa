import type { MergeMethod, MergeObstacle, PullRequestDetails } from '@vinyasa/core';
import { ChevronDown, GitMerge } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../ui/button.tsx';
import { storedChoice } from '../ui/storage.ts';
import { Menu } from '../ui/menu.tsx';
import { showToast } from '../ui/toasts.tsx';
import { useSharedValue } from '../ui/keyed-state.ts';
import { referenceOf } from './address.ts';
import type { Act } from './details.ts';

const METHOD_LABEL: Record<MergeMethod, string> = {
  squash: 'Squash and merge',
  merge: 'Create a merge commit',
  rebase: 'Rebase and merge',
};
const OBSTACLE_LABEL: Record<MergeObstacle, string> = {
  conflicts: 'Conflicts with the base branch',
  behind: 'The branch must be updated first',
  rules: 'The rules of the repository are not met yet',
  checking: 'Checking if it can be merged...',
};

const chosenMethod = storedChoice<MergeMethod | 'preferred'>('merge-method', ['squash', 'merge', 'rebase', 'preferred'], 'preferred');

export function mergeProblem({ pullRequest, obstacle }: PullRequestDetails): string | null {
  if (pullRequest.state === 'draft') {
    return 'This is a draft';
  }
  return obstacle && OBSTACLE_LABEL[obstacle];
}

export function MergeButton({ details, act }: { details: PullRequestDetails; act: Act }) {
  const { pullRequest, mergeMethods } = details;
  const [anchor, setAnchor] = useState<Element | null>(null);
  const [isMerging, setMerging] = useState(false);
  const chosen = useSharedValue(chosenMethod);
  const method = mergeMethods.find((candidate) => candidate === chosen) ?? mergeMethods[0];
  const problem = mergeProblem(details);
  if (method === undefined || (pullRequest.state !== 'open' && pullRequest.state !== 'draft')) {
    return null;
  }

  const hasConcern = pullRequest.checks === 'failing' || pullRequest.review === 'changesRequested';
  const variant = hasConcern ? 'secondary' : 'primary';

  async function merge(wanted: MergeMethod): Promise<void> {
    setMerging(true);
    const isMerged = await act({ type: 'merge', method: wanted, commit: pullRequest.headCommit }, 'The pull request was not merged');
    setMerging(false);
    if (isMerged) {
      showToast({ title: `${referenceOf(pullRequest)} is merged` });
    }
  }

  return (
    <span className="flex">
      <Button
        variant={variant}
        disabled={problem !== null || isMerging}
        title={problem ?? `${METHOD_LABEL[method]} into ${pullRequest.baseBranch}`}
        className={mergeMethods.length > 1 ? 'rounded-r-none' : ''}
        onClick={() => void merge(method)}
      >
        <GitMerge size={14} />
        {isMerging ? (
          'Merging...'
        ) : (
          <>
            <span className="max-md:hidden">{METHOD_LABEL[method]}</span>
            <span className="md:hidden">Merge</span>
          </>
        )}
      </Button>
      {mergeMethods.length > 1 && (
        <Button
          variant={variant}
          aria-label="Choose how to merge"
          aria-haspopup="listbox"
          disabled={isMerging}
          className={`rounded-l-none px-1.5! ${hasConcern ? '-ml-px' : 'border-l border-white/25'}`}
          onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
        >
          <ChevronDown size={13} />
        </Button>
      )}
      {anchor && (
        <Menu
          isPlain
          anchor={anchor}
          placement="bottom-end"
          options={mergeMethods.map((candidate) => ({ id: candidate, label: METHOD_LABEL[candidate], checked: candidate === method }))}
          onChoose={(id) => {
            const next = mergeMethods.find((candidate) => candidate === id);
            if (next) {
              chosenMethod.set(next);
            }
          }}
          onClose={() => setAnchor(null)}
        />
      )}
    </span>
  );
}
