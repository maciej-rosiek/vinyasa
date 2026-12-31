import { ArrowLeft } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { z } from 'zod';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { keptInTab } from '../ui/storage.ts';
import { usePageName } from './page-name.ts';

const DETAIL_PAGES = ['/issue/', '/review/'];

const originPath: SharedValue<string | null> = new SharedValue<string | null>(
  keptInTab('origin', z.string().nullable(), () => originPath.value) ?? null,
);
const originOfReview: SharedValue<string | null> = new SharedValue<string | null>(
  keptInTab('review-origin', z.string().nullable(), () => originOfReview.value) ?? null,
);

export function useOrigins(): void {
  const [path] = useLocation();
  useEffect(() => {
    if (path !== '/' && !DETAIL_PAGES.some((page) => path.startsWith(page))) {
      originPath.set(path);
    }
    if (path !== '/' && !path.startsWith('/review/')) {
      originOfReview.set(path);
    }
  }, [path]);
}

export function BackLink({ projectId = null, from = 'issue' }: { projectId?: string | null; from?: 'issue' | 'review' }) {
  const path = useSharedValue(from === 'issue' ? originPath : originOfReview);
  const name = usePageName(path ?? '');
  if (path === null || name === undefined) {
    return null;
  }
  const isNamedNext = path === `/project/${projectId}`;
  return (
    <>
      <Link
        href={path}
        aria-label={`Back to ${name}`}
        title={`Back to ${name}`}
        className="-ml-1.5 flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-ink-muted hover:bg-active hover:text-ink"
      >
        <ArrowLeft size={15} />
        {!isNamedNext && <span className="max-w-44 truncate max-md:hidden">{name}</span>}
      </Link>
      {!isNamedNext && <span className="mx-1 h-4 shrink-0 border-l border-line-strong" />}
    </>
  );
}
