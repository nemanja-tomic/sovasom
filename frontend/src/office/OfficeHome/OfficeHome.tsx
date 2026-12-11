import { useEffect, useState, type ReactNode } from 'react';
import { useScreen } from '@/shared/navigation/navigation';
import { ScreenLink } from '@/shared/ScreenLink/ScreenLink';
import type { Account } from '@/shared/api/api';
import { Brand } from '@/shared/Brand/Brand';
import { Button } from '@/design-system/Button/Button';

export function OfficeHome({
  account,
  onSignOut,
  notice,
  notices,
  colleagues,
  profile,
  menus,
  runs,
  history,
}: {
  account: Account;
  onSignOut: () => Promise<void>;
  notice?: string;
  notices?: ReactNode;
  colleagues?: ReactNode;
  profile?: ReactNode;
  menus?: ReactNode;
  runs: ReactNode;
  history?: ReactNode;
}) {
  const path = useScreen().split('?')[0];
  const screen =
    path === '/' ||
    path === '/runs' ||
    /^\/runs\/[^/]+(?:\/shopping|\/request(?:\/edit)?)?$/.test(path)
      ? 'runs'
      : path === '/history'
        ? 'history'
        : path === '/colleagues'
          ? account.is_administrator
            ? 'colleagues'
            : 'forbidden'
          : path === '/account'
            ? 'account'
            : path === '/menus'
              ? 'menus'
              : 'missing';
  const screenTitle =
    screen === 'runs'
      ? 'Office runs'
      : screen === 'menus'
        ? 'Menus'
        : screen === 'history'
          ? 'Run history'
          : screen === 'colleagues'
            ? 'Colleagues'
            : screen === 'account'
              ? 'Account'
              : 'Screen unavailable';
  useEffect(() => {
    document.title = `${screenTitle} · SovaSom`;
  }, [screenTitle]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function signOut() {
    setPending(true);
    try {
      await onSignOut();
    } catch {
      setError('Could not sign out. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <header className="site-header">
        <Brand />
        <div className="account">
          <div className="account-details">
            <strong>{account.display_name}</strong>
            <span>{account.email}</span>
          </div>
          <Button variant="secondary" onClick={signOut} disabled={pending}>
            {pending ? 'Signing out…' : 'Sign out'}
          </Button>
        </div>
      </header>
      <nav className="site-nav" aria-label="Office navigation">
        <ScreenLink
          href="/runs"
          aria-current={screen === 'runs' ? 'page' : undefined}
        >
          Office runs
        </ScreenLink>
        <ScreenLink
          href="/menus"
          aria-current={screen === 'menus' ? 'page' : undefined}
        >
          Menus
        </ScreenLink>
        <ScreenLink
          href="/account"
          aria-current={screen === 'account' ? 'page' : undefined}
        >
          Account
        </ScreenLink>
        {account.is_administrator && (
          <ScreenLink
            href="/history"
            aria-current={screen === 'history' ? 'page' : undefined}
          >
            Run history
          </ScreenLink>
        )}
        {account.is_administrator && (
          <ScreenLink
            href="/colleagues"
            aria-current={screen === 'colleagues' ? 'page' : undefined}
          >
            Colleagues
          </ScreenLink>
        )}
      </nav>
      <main className="page">
        <div className="intro">
          <p className="eyebrow">A little office happiness</p>
          <h1>{screenTitle}</h1>
          <p className="muted">Two stops. One office. Excellent taste.</p>
        </div>
        <div className="stack">
          {notice && (
            <p role="status" className="alert">
              {notice}
            </p>
          )}
          {error && (
            <p role="alert" className="alert">
              {error}
            </p>
          )}
          {notices}
          {screen === 'runs' && runs}
        </div>
        {screen === 'menus' && menus}
        {screen === 'history' && history}
        {screen === 'account' && profile}
        {screen === 'colleagues' && colleagues && (
          <div className="colleagues">{colleagues}</div>
        )}
        {(screen === 'missing' || screen === 'forbidden') && (
          <div className="stack">
            <p>
              {screen === 'forbidden'
                ? 'Office administrator access is required. Your permission may have changed.'
                : 'This screen does not exist or is not available to your account.'}
            </p>
            <ScreenLink href="/runs">Back to Office runs</ScreenLink>
          </div>
        )}
        <p className="office-note muted">
          Your private office corner for coffee and bakery trips.
        </p>
      </main>
    </>
  );
}
