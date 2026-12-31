import { useMemo } from 'react';
import { ApprovePage } from './agents/approve-page.tsx';
import { ReplicaContext, useConnection } from './replica/index.ts';
import { useSession } from './session.ts';
import { Shell } from './shell/shell.tsx';
import { ConnectPage } from './sign-in/connect-page.tsx';
import { RedeemPage } from './sign-in/redeem-page.tsx';
import { SignInPage } from './sign-in/sign-in-page.tsx';
import { Actions, ActionsContext } from './tasks/actions.ts';
import { Button } from './ui/button.tsx';
import { Logo } from './ui/icons.tsx';
import { Toasts } from './ui/toasts.tsx';

export function App() {
  return (
    <>
      <Screen />
      <Toasts />
    </>
  );
}

function Screen() {
  const { view, replica, reload } = useSession();
  const actions = useMemo(() => (replica ? new Actions(replica) : null), [replica]);

  if (location.pathname === '/sign-in' && location.hash.length > 1 && view.state !== 'loading') {
    return <RedeemPage token={location.hash.slice(1)} onSignedIn={reload} />;
  }
  switch (view.state) {
    case 'loading':
      return <Splash message="" />;
    case 'unreachable':
      return (
        <Splash message="The server does not answer.">
          <Button onClick={() => void reload()}>Try again</Button>
        </Splash>
      );
    case 'signedOut':
      return <SignInPage options={view.options} onSignedIn={reload} />;
    case 'unconnected':
      return <ConnectPage person={view.person} providers={view.providers} onChanged={reload} />;
    case 'connected':
      if (location.pathname === '/connect-agent') {
        return <ApprovePage session={view.session} onSessionChanged={reload} />;
      }
      return replica && actions ? (
        <ReplicaContext value={replica}>
          <ActionsContext value={actions}>
            <LoadedShell onSessionChanged={reload} />
          </ActionsContext>
        </ReplicaContext>
      ) : (
        <Splash message="" />
      );
  }
}

function LoadedShell({ onSessionChanged }: { onSessionChanged(): Promise<void> }) {
  const { isLoaded, connection } = useConnection();
  if (isLoaded) {
    return <Shell onSessionChanged={onSessionChanged} />;
  }
  return <Splash message={connection === 'offline' ? 'Waiting for the server.' : 'Loading your workspace. This happens once.'} />;
}

function Splash({ message, children }: { message: string; children?: React.ReactNode }) {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-4 text-ink-muted">
      <Logo size={36} />
      <p className="min-h-5">{message}</p>
      {children}
    </main>
  );
}
