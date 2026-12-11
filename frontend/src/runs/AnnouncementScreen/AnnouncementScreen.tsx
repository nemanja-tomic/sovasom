import { useEffect, useRef, useState } from 'react';
import { ApiError, type OfficeRun } from '@/shared/api/api';
import { useVisitDraft } from '@/shared/drafts/drafts';
import { navigate } from '@/shared/navigation/navigation';
import { ScreenLink } from '@/shared/ScreenLink/ScreenLink';
import { Button } from '@/design-system/Button/Button';
import { Postcard } from '@/design-system/Postcard/Postcard';
import { TextField } from '@/design-system/TextField/TextField';

export function AnnouncementScreen({
  load,
  announce,
}: {
  load: () => Promise<OfficeRun | null>;
  announce: (minutes: number) => Promise<OfficeRun>;
}) {
  const [draft, setDraft] = useVisitDraft<{ duration: number; custom: string }>(
    'run:announcement',
  );
  const duration = draft?.duration ?? 15;
  const custom = draft?.custom ?? '';
  const [active, setActive] = useState<OfficeRun | null>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const generation = useRef(0);
  const valid =
    custom === '' ||
    (Number.isInteger(Number(custom)) &&
      Number(custom) >= 1 &&
      Number(custom) <= 180);
  const minutes = custom !== '' && valid ? Number(custom) : duration;
  useEffect(() => {
    let live = true;
    async function refresh() {
      const current = ++generation.current;
      try {
        const run = await load();
        if (live && current === generation.current) setActive(run);
      } catch {
        if (live && current === generation.current)
          setError('Could not check the active run. Try again.');
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    window.addEventListener('focus', refresh);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [load]);
  async function submit() {
    if (saving.current || !valid) return;
    saving.current = true;
    generation.current++;
    setPending(true);
    setError('');
    try {
      const current = await load();
      if (current) {
        setActive(current);
        setError(
          'A colleague has already announced a run. Your choices are retained.',
        );
        return;
      }
      const created = await announce(minutes);
      setDraft(undefined);
      navigate(`/runs?announced=${encodeURIComponent(created.id)}`, true);
    } catch (problem) {
      setError(
        problem instanceof ApiError
          ? problem.message
          : 'Could not announce the run. Check your connection and try again.',
      );
      try {
        setActive(await load());
      } catch {
        /* Retain the form and original error. */
      }
    } finally {
      saving.current = false;
      setPending(false);
    }
  }
  return (
    <section className="stack" aria-label="Announce a run">
      <ScreenLink href="/runs">Office runs</ScreenLink>
      <Postcard className="empty-run stack">
        <h2>Announce a run</h2>
        <p>
          Every run includes the coffee shop and bakery. We’ll give your run its
          own title.
        </p>
        {error && <p role="alert">{error}</p>}
        {active ? (
          <p>
            A run is already active: {active.title}.{' '}
            <ScreenLink href="/runs">View the active run</ScreenLink> Your
            announcement choices are retained.
          </p>
        ) : active === undefined ? (
          <p role="status">Checking for the office’s active run…</p>
        ) : null}
        <div
          className="duration-picker"
          role="group"
          aria-label="Request window"
        >
          {[5, 10, 15, 30].map((value) => (
            <button
              key={value}
              type="button"
              disabled={pending}
              aria-pressed={custom === '' && duration === value}
              onClick={() => setDraft({ duration: value, custom: '' })}
            >
              {value} min
            </button>
          ))}
        </div>
        <TextField
          label="Custom minutes (1–180)"
          type="number"
          min={1}
          max={180}
          step={1}
          disabled={pending}
          value={custom}
          onChange={(event) =>
            setDraft({ duration, custom: event.target.value })
          }
          error={!valid ? 'Enter a whole number from 1 to 180.' : undefined}
        />
        <Button
          disabled={pending || !valid || active !== null}
          onClick={() => void submit()}
        >
          {pending ? 'Announcing…' : `Announce a ${minutes}-minute run`}
        </Button>
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => setDraft(undefined)}
        >
          Discard choices
        </Button>
      </Postcard>
    </section>
  );
}
