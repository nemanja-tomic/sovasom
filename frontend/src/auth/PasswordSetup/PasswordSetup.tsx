import { useState, type FormEvent } from 'react';
import { Button } from '@/design-system/Button/Button';
import { Postcard } from '@/design-system/Postcard/Postcard';
import { TextField } from '@/design-system/TextField/TextField';

export function PasswordSetup({
  onSubmit,
  onSignOut,
}: {
  onSubmit: (password: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (data.get('password') !== data.get('confirmation')) {
      setError('Passwords must match.');
      return;
    }
    setPending(true);
    setError('');
    try {
      await onSubmit(String(data.get('password')));
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not save password. Try again.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="page">
      <div className="sign-in">
        <Postcard>
          <form onSubmit={submit} aria-busy={pending}>
            <h1>Choose your password</h1>
            <p>
              Set a personal password before entering the office. Use at least
              12 characters. You’ll sign in again afterwards.
            </p>
            {error && (
              <p className="alert" role="alert">
                {error}
              </p>
            )}
            <TextField
              label="New password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={1024}
              disabled={pending}
            />
            <TextField
              label="Confirm password"
              name="confirmation"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={1024}
              disabled={pending}
            />
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : 'Save personal password'}
            </Button>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={async () => {
                try {
                  await onSignOut();
                } catch {
                  setError('Could not sign out. Try again.');
                }
              }}
            >
              Sign out
            </Button>
          </form>
        </Postcard>
      </div>
    </main>
  );
}
