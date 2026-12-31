import { ExternalLink } from 'lucide-react';
import { useReplica } from '../replica/index.ts';
import { IconLink } from '../ui/button.tsx';

export function OpenInProvider({ url, owner }: { url: string | undefined; owner?: string | undefined }) {
  const { session } = useReplica();
  return url ? (
    <IconLink label={`Open in ${owner ?? session.provider.name}`} href={url}>
      <ExternalLink size={15} />
    </IconLink>
  ) : null;
}

export function OpenInProviderOnHover({ url, className = '' }: { url: string | undefined; className?: string }) {
  const { session } = useReplica();
  return url ? (
    <IconLink
      label={`Open in ${session.provider.name}`}
      href={url}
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
