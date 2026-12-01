import { RequestPanel, type RequestActions } from './RequestPanel';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, type OfficeRun } from './api';
import { Button } from './design-system/Button';
import { Postcard } from './design-system/Postcard';

const quickDurations = [5, 10, 15, 30];
const belgrade = 'Europe/Belgrade';

export type RunActions = {
  requests?: (id: string) => RequestActions;
  load: () => Promise<OfficeRun | null>;
  announce: (minutes: number) => Promise<OfficeRun>;
  cancel: (id: string, reason?: string) => Promise<OfficeRun>;
};

export function RunsPanel({
  accountId,
  administrator,
  actions,
}: {
  accountId: string;
  administrator: boolean;
  actions: RunActions;
}) {
  const [run, setRun] = useState<OfficeRun | null>();
  const [duration, setDuration] = useState(15);
  const [custom, setCustom] = useState('');
  const [now, setNow] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    let live = true;
    let pendingRefresh = false;
    async function refresh() {
      if (pendingRefresh) return;
      pendingRefresh = true;
      try {
        const latest = await actions.load();
        if (live) {
          setRun(latest);
          setError('');
        }
      } catch {
        if (live) setError('Could not refresh the active run. Reconnecting…');
      } finally {
        pendingRefresh = false;
      }
    }
    void refresh();
    const poll = window.setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === 'visible') void refresh();
    }, 5000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      live = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [actions]);

  const requestRunId = run?.id;
  const requestActions = useMemo(
    () => (requestRunId ? actions.requests?.(requestRunId) : undefined),
    [requestRunId, actions],
  );

  const wholeMinutes = custom === '' ? undefined : Number(custom);
  const validCustom =
    wholeMinutes !== undefined &&
    Number.isInteger(wholeMinutes) &&
    wholeMinutes >= 1 &&
    wholeMinutes <= 180;
  const selectedMinutes = validCustom ? wholeMinutes : duration;

  async function announce() {
    setPending(true);
    setError('');
    setNotice('');
    try {
      const created = await actions.announce(selectedMinutes);
      setRun(created);
      setNotice('Your run is on. The request window has started.');
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 409) {
        setNotice(
          'A colleague announced a run at the same time. Showing their run.',
        );
        try {
          setRun(await actions.load());
        } catch {
          setError(
            'The announcement conflicted and the active run could not be refreshed.',
          );
        }
      } else {
        setError(
          'Could not announce the run. Check your connection and try again.',
        );
      }
    } finally {
      setPending(false);
    }
  }

  async function cancel() {
    if (!run) return;
    setPending(true);
    setError('');
    try {
      await actions.cancel(run.id, reason.trim() || undefined);
      setRun(undefined);
      setConfirmCancel(false);
      setReason('');
      setNotice('Run cancelled.');
      try {
        setRun(await actions.load());
      } catch {
        setError(
          'Run cancelled, but the latest office state could not be refreshed. Reconnecting…',
        );
      }
    } catch (problem) {
      setError(
        problem instanceof ApiError && problem.status === 409
          ? 'This run has already ended. Refreshing the latest state.'
          : 'Could not cancel the run. Check your connection and try again.',
      );
      try {
        setRun(await actions.load());
      } catch {
        // Keep the last authoritative state visible while reconnecting.
      }
    } finally {
      setPending(false);
    }
  }

  async function refreshAfterRequestConflict(message: string) {
    try {
      const latest = await actions.load();
      if (latest?.id !== run?.id) setNotice(message);
      setRun(latest);
    } catch {
      // RequestPanel keeps the rejection visible while the office reconnects.
    }
  }

  const remaining =
    run && run.status === 'accepting' && now
      ? Math.max(0, Math.ceil((new Date(run.closes_at).getTime() - now) / 1000))
      : 0;
  const canCancel = run && (run.runner_id === accountId || administrator);
  const closeTime = run
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: belgrade,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(run.closes_at))
    : '';
  const runDate = run
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: belgrade,
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date(run.created_at))
    : '';

  return (
    <section className="runs-panel stack" aria-labelledby="run-section-title">
      <div className="run-section-heading">
        <p className="eyebrow">The office noticeboard</p>
        <h2 id="run-section-title">Today’s run</h2>
      </div>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="alert">
          {notice}
        </p>
      )}
      {run ? (
        <Postcard className="active-run" aria-labelledby="active-run-title">
          <div className="run-status">
            <span aria-hidden="true">✳</span>{' '}
            {run.status === 'shopping' ? 'Shopping' : 'Accepting requests'}
          </div>
          <h3 id="active-run-title">{run.title}</h3>
          <p>Runner: {run.runner_name}</p>
          <p className="run-date">{runDate}</p>
          {run.status === 'accepting' ? (
            <div className="run-deadline">
              <div>
                <span className="eyebrow">Requests close</span>
                <strong>{closeTime}</strong>
              </div>
              <div>
                <span className="eyebrow">Time remaining</span>
                <strong aria-live="off">
                  {!now
                    ? '—'
                    : remaining > 0
                      ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
                      : 'Closing now'}
                </strong>
              </div>
            </div>
          ) : (
            <p>Requests are closed. The runner is shopping.</p>
          )}
          {requestActions && (
            <RequestPanel
              key={run.id}
              actions={requestActions}
              onConflict={(message) =>
                void refreshAfterRequestConflict(message)
              }
              locked={run.status !== 'accepting' || (!!now && remaining === 0)}
            />
          )}
          {canCancel && !confirmCancel && (
            <Button variant="secondary" onClick={() => setConfirmCancel(true)}>
              Cancel this run
            </Button>
          )}
          {confirmCancel && (
            <div className="cancel-confirmation stack">
              <strong>Cancel this run?</strong>
              <p>The run will end and the office can start another one.</p>
              <label className="field">
                Optional reason
                <input
                  value={reason}
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <div className="run-actions">
                <Button onClick={() => void cancel()} disabled={pending}>
                  {pending ? 'Cancelling…' : 'Confirm cancellation'}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setConfirmCancel(false)}
                  disabled={pending}
                >
                  Keep run
                </Button>
              </div>
            </div>
          )}
        </Postcard>
      ) : run === null ? (
        <Postcard className="empty-run" aria-labelledby="empty-run-title">
          <div className="run-stamp" aria-hidden="true">
            ☕<br />
            🥐
          </div>
          <div className="stack">
            <h3 id="empty-run-title">No active run</h3>
            <p>
              Make a little office outing happen. Every run includes the coffee
              shop and bakery.
            </p>
            <div
              className="duration-picker"
              role="group"
              aria-label="Request window"
            >
              {quickDurations.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  aria-pressed={custom === '' && duration === minutes}
                  onClick={() => {
                    setDuration(minutes);
                    setCustom('');
                  }}
                >
                  {minutes} min
                </button>
              ))}
            </div>
            <label className="field duration-custom">
              Custom minutes (1–180)
              <input
                type="number"
                min={1}
                max={180}
                step={1}
                value={custom}
                onChange={(event) => setCustom(event.target.value)}
                aria-invalid={custom !== '' && !validCustom}
              />
            </label>
            {custom !== '' && !validCustom && (
              <p className="field-error" role="alert">
                Enter a whole number from 1 to 180.
              </p>
            )}
            <Button
              onClick={() => void announce()}
              disabled={pending || (custom !== '' && !validCustom)}
            >
              {pending
                ? 'Announcing…'
                : `Announce a ${selectedMinutes}-minute run`}
            </Button>
          </div>
        </Postcard>
      ) : (
        <Postcard className="empty-run">
          <p>Checking for the office’s active run…</p>
        </Postcard>
      )}
    </section>
  );
}
