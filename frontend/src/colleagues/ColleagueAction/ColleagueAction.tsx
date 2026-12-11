import { useState } from 'react';
import { Button } from '@/design-system/Button/Button';

const confirmationLabels = {
  leave: 'Confirm leaving',
  remove: 'Confirm removal',
  restore: 'Confirm restoration',
  delete: 'Permanently delete account',
};

export function ColleagueAction({
  kind,
  name,
  disabled,
  onConfirm,
}: {
  kind: 'leave' | 'remove' | 'restore' | 'delete';
  name?: string;
  disabled?: boolean;
  onConfirm: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const label =
    kind === 'leave'
      ? 'Leave office'
      : kind === 'remove'
        ? `Remove office access for ${name}`
        : kind === 'restore'
          ? `Restore office access for ${name}`
          : `Delete account for ${name}`;

  async function confirm() {
    setPending(true);
    setError('');
    try {
      await onConfirm();
      setConfirming(false);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : kind === 'delete'
            ? 'Could not delete the account.'
            : 'Could not update office access.',
      );
    } finally {
      setPending(false);
    }
  }

  if (!confirming)
    return (
      <Button
        variant="secondary"
        disabled={disabled}
        onClick={() => setConfirming(true)}
      >
        {label}
      </Button>
    );

  return (
    <section className="stack" aria-label={label} aria-busy={pending}>
      {kind === 'delete' ? (
        <>
          <p>
            Proceed only after confirming that {name} requested account
            deletion. This permanently erases their email, display name,
            credentials, and notification settings and signs them out on every
            device. Shared history will show Deleted colleague and their request
            notes will be erased.
          </p>
          <p>
            Any active run they are running will be cancelled. A request on
            another run will be withdrawn while it accepts requests and kept
            once Shopping starts.
          </p>
        </>
      ) : kind === 'restore' ? (
        <p>
          {name} can sign in with the same account. They return as a member,
          with no elevated permissions. Withdrawn requests stay withdrawn.
        </p>
      ) : (
        <>
          <p>
            {kind === 'leave'
              ? 'You will lose office access on every device.'
              : `${name} will lose office access on every device.`}{' '}
            The account and earlier history are kept.
          </p>
          <p>
            Any active run {kind === 'leave' ? 'you are' : 'they are'} running
            will be cancelled. A request on another run will be withdrawn while
            it accepts requests and kept once Shopping starts.
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <Button disabled={disabled || pending} onClick={confirm}>
        {confirmationLabels[kind]}
      </Button>
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() => {
          setError('');
          setConfirming(false);
        }}
      >
        Back
      </Button>
    </section>
  );
}
