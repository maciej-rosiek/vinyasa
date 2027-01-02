import { PanelLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from '../ui/button.tsx';
import { useSharedValue } from '../ui/keyed-state.ts';
import { storedFlag } from '../ui/storage.ts';
import { OpenInProvider } from './open-in-provider.tsx';
import type { ProviderPage } from './open-in-provider.tsx';

export const sidebarIsOpen = storedFlag('sidebar', matchMedia('(min-width: 900px)').matches);

export interface ScreenHeaderProps {
  title: ReactNode;
  providerPage?: ProviderPage | null;
  children?: ReactNode;
}

export function ScreenHeader({ title, providerPage = null, children }: ScreenHeaderProps) {
  const isOpen = useSharedValue(sidebarIsOpen);
  return (
    <header className="flex h-11 shrink-0 items-center gap-1 border-b border-line pr-3 pl-4">
      {!isOpen && (
        <IconButton label="Show sidebar" className="-ml-2" onClick={() => sidebarIsOpen.set(true)}>
          <PanelLeft size={15} />
        </IconButton>
      )}
      <h1 className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">{title}</h1>
      {children}
      <OpenInProvider page={providerPage} />
    </header>
  );
}
