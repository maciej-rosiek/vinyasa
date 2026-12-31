import { IconButton } from '../ui/button.tsx';
import { useSharedValue } from '../ui/keyed-state.ts';
import { readStored, storedChoice } from '../ui/storage.ts';

const WIDTHS = ['narrow', 'wide', 'full'] as const;

type Width = (typeof WIDTHS)[number];

const LABELS: Record<Width, string> = { narrow: 'narrow', wide: 'wide', full: 'full width' };
const CLASSES: Record<Width, string> = { narrow: 'max-w-190', wide: 'max-w-[calc((var(--spacing)*190+100%)/2)]', full: '' };
const LINES: Record<Width, number> = { narrow: 4, wide: 8, full: 12 };

const issueWidth = storedChoice('issue-width', WIDTHS, readStored('wide-issue') === '1' ? 'full' : 'narrow');

export function useIssueWidthClass(): string {
  return CLASSES[useSharedValue(issueWidth)];
}

export function IssueWidthButton() {
  const width = useSharedValue(issueWidth);
  const next = WIDTHS[(WIDTHS.indexOf(width) + 1) % WIDTHS.length] ?? 'narrow';
  return (
    <IconButton label={`Width: ${LABELS[width]}, change to ${LABELS[next]}`} className="max-md:hidden" onClick={() => issueWidth.set(next)}>
      <WidthIcon width={width} />
    </IconButton>
  );
}

function WidthIcon({ width }: { width: Width }) {
  const half = LINES[width] / 2;
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="0.7" y="1.7" width="14.6" height="12.6" rx="2" />
      {[5, 8, 11].map((y) => (
        <path key={y} d={`M${8 - half + 0.7} ${y}H${8 + half - 0.7}`} />
      ))}
    </svg>
  );
}
