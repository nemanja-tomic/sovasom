import { useState, type FormEvent } from 'react';
import { useVisitDraft } from '@/shared/drafts/drafts';
import { ColleagueAction } from '@/colleagues/ColleagueAction/ColleagueAction';
import type { Account } from '@/shared/api/api';
import { Button } from '@/design-system/Button/Button';
import { Postcard } from '@/design-system/Postcard/Postcard';
import { TextField } from '@/design-system/TextField/TextField';

export function Profile({
  account,
  saveName,
  changePassword,
  leaveOffice,
}: {
  account: Account;
  leaveOffice?: () => Promise<void>;
  saveName: (name: string) => Promise<void>;
  changePassword: (current: string, password: string) => Promise<void>;
}) {
  const [nameDraft, setNameDraft] = useVisitDraft<string>(
    `profile:${account.id}:name`,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>, password: boolean) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError('');
    setNotice('');
    try {
      if (password) {
        if (data.get('password') !== data.get('confirm'))
          throw new Error('Passwords must match.');
        await changePassword(
          String(data.get('current')),
          String(data.get('password')),
        );
        form.reset();
      } else {
        await saveName(String(data.get('name')));
        setNameDraft(undefined);
        setNotice('Display name saved.');
      }
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not save changes.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Postcard tone="green">
      <section className="stack" aria-label="Your profile">
        <h2>Your profile</h2>
        <p>
          Login email: {account.email}. To correct it or recover your password,
          ask an office administrator who can confirm your identity outside the
          app.
        </p>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <form className="stack" onSubmit={(event) => void submit(event, false)}>
          <TextField
            label="Your display name"
            name="name"
            value={nameDraft ?? account.display_name}
            onChange={(event) => {
              setNameDraft(
                event.target.value === account.display_name
                  ? undefined
                  : event.target.value,
              );
              setNotice('');
            }}
            required
            maxLength={100}
            pattern=".*\S.*"
            disabled={pending}
          />
          <Button type="submit" disabled={pending}>
            Save display name
          </Button>
          {nameDraft !== undefined && (
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setNameDraft(undefined);
                setError('');
                setNotice('');
              }}
            >
              Discard display name changes
            </Button>
          )}
        </form>
        <form className="stack" onSubmit={(event) => void submit(event, true)}>
          <TextField
            label="Current password"
            name="current"
            type="password"
            autoComplete="current-password"
            required
            maxLength={1024}
            disabled={pending}
          />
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
            label="Confirm new password"
            name="confirm"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={1024}
            disabled={pending}
          />
          <p>Changing your password signs out every device.</p>
          <Button type="submit" disabled={pending}>
            Change password
          </Button>
        </form>
        {leaveOffice && (
          <ColleagueAction
            kind="leave"
            disabled={pending}
            onConfirm={leaveOffice}
          />
        )}
      </section>
    </Postcard>
  );
}
