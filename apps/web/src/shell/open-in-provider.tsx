import { ExternalLink } from 'lucide-react';
import type { RecordKind } from '@vinyasa/core';
import { useWorkspaceOf } from '../replica/index.ts';
import { IconLink } from '../ui/button.tsx';

export interface ProviderPage {
  url: string;
  owner: string;
}

export function useProviderPage(kind: RecordKind, record: { id: string; url: string } | undefined): ProviderPage | null {
  const workspace = useWorkspaceOf(kind, record?.id ?? null);
  return record && record.url !== '' ? { url: record.url, owner: workspace?.provider.name ?? 'the task tracker' } : null;
}

export function OpenInProvider({ page }: { page: ProviderPage | null }) {
  return page ? (
    <IconLink label={`Open in ${page.owner}`} href={page.url}>
      <ExternalLink size={15} />
    </IconLink>
  ) : null;
}

export function OpenInProviderOnHover(props: { kind: RecordKind; record: { id: string; url: string } | undefined; className?: string }) {
  const { kind, record, className = '' } = props;
  const page = useProviderPage(kind, record);
  return page ? (
    <IconLink
      label={`Open in ${page.owner}`}
      href={page.url}
      tabIndex={-1}
      draggable={false}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      className={`size-6 opacity-0 group-hover:opacity-100 ${className}`}
    >
      <ExternalLink size={13} />
    </IconLink>
  ) : null;
}
