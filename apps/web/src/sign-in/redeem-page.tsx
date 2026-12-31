import { api } from '../replica/index.ts';
import { Button } from '../ui/button.tsx';
import { Card, Problem, WIDE, useAttempt } from './form.tsx';

export function RedeemPage({ token, onSignedIn }: { token: string; onSignedIn(): Promise<void> }) {
  const { problem, isBusy, attempt } = useAttempt();
  const signIn = () =>
    void attempt(async () => {
      const { path } = await api.redeemSignInLink(token);
      history.replaceState(null, '', path);
      await onSignedIn();
    });
  return (
    <Card title="Sign in to Vinyasa">
      <Button variant="primary" className={WIDE} disabled={isBusy} onClick={signIn}>
        Sign in
      </Button>
      <Problem message={problem} />
      {problem !== null && (
        <Button variant="ghost" className={WIDE} onClick={() => location.assign('/')}>
          Ask for a new link
        </Button>
      )}
    </Card>
  );
}
