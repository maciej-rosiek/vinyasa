import type { TaskGroup } from '@vinyasa/lists';
import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { IconButton } from '../ui/button.tsx';
import { useShared } from '../ui/keyed-state.ts';
import { usePageKey } from '../ui/scroll-memory.ts';
import { useShortcuts } from '../ui/shortcuts.ts';
import { changeFolding, shownTrees, useFolding } from './folding.ts';

const NAMES = { groups: 'all groups', trees: 'all sub-issues' };

type Step = keyof typeof NAMES;

export function FoldButtons({ groups, isSearching }: { groups: TaskGroup[]; isSearching: boolean }) {
  const pageKey = usePageKey();
  const { closedGroups } = useFolding(pageKey);
  const hasExpanded = useShared(shownTrees, (trees) => trees.hasExpanded) && !isSearching;
  const hasCollapsed = useShared(shownTrees, (trees) => trees.hasCollapsed) && !isSearching;
  const closed = new Set(closedGroups);
  const hasClosedGroup = groups.some(({ id, subgroups }) => closed.has(id) || subgroups.some((subgroup) => closed.has(subgroup.id)));
  const nextToExpand: Step | null = hasClosedGroup ? 'groups' : hasCollapsed ? 'trees' : null;
  const nextToCollapse: Step | null = hasExpanded ? 'trees' : groups.some(({ id }) => !closed.has(id)) ? 'groups' : null;

  function expand(): void {
    if (nextToExpand === 'groups') {
      changeFolding(pageKey, () => ({ closedGroups: [] }));
    } else if (nextToExpand === 'trees') {
      changeFolding(pageKey, () => ({ trees: 'expanded', toggledTrees: [] }));
    }
  }

  function collapse(): void {
    if (nextToCollapse === 'groups') {
      changeFolding(pageKey, () => ({ closedGroups: groups.map(({ id }) => id) }));
    } else if (nextToCollapse === 'trees') {
      changeFolding(pageKey, () => ({ trees: 'collapsed', toggledTrees: [] }));
    }
  }

  useShortcuts({ 'shift+arrowright': expand, 'shift+arrowleft': collapse });

  return (
    <>
      <IconButton label={`Collapse ${NAMES[nextToCollapse ?? 'groups']}`} disabled={nextToCollapse === null} onClick={collapse}>
        <ChevronsDownUp size={15} />
      </IconButton>
      <IconButton label={`Expand ${NAMES[nextToExpand ?? 'groups']}`} disabled={nextToExpand === null} onClick={expand}>
        <ChevronsUpDown size={15} />
      </IconButton>
    </>
  );
}
