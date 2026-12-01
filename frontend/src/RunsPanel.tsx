import { RequestPanel, type RequestActions } from './RequestPanel';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, type OfficeRun, type RunDetail } from './api';
import { Button } from './design-system/Button';
import { Postcard } from './design-system/Postcard';
import { TextField } from './design-system/TextField';

const quickDurations = [5, 10, 15, 30];
const belgrade = 'Europe/Belgrade';
const shops = [
  { id: 'coffee', name: 'Coffee shop' },
  { id: 'bakery', name: 'Bakery' },
];
const pendingLabels = {
  announce: 'Announcing…',
  deadline: 'Saving closing time…',
  close: 'Closing requests…',
  collect: 'Marking collected…',
  cancel: 'Cancelling…',
};

function isTerminal(run: OfficeRun) {
  return run.status === 'collected' || run.status === 'cancelled';
}

function validMinutes(value: string) {
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 180;
}

function describeLine(line: {
  quantity: number;
  name: string;
  coffee_choice: string | null;
}) {
  return `${line.quantity} × ${line.name}${line.coffee_choice ? ` · ${line.coffee_choice}` : ''}`;
}

export type RunActions = {
  requests?: (id: string) => RequestActions;
  load: () => Promise<OfficeRun | null>;
  announce: (minutes: number) => Promise<OfficeRun>;
  detail: (id: string) => Promise<RunDetail>;
  changeDeadline: (run: OfficeRun, minutes: number) => Promise<OfficeRun>;
  close: (run: OfficeRun) => Promise<OfficeRun>;
  collect: (run: OfficeRun) => Promise<OfficeRun>;
  cancel: (run: OfficeRun, reason?: string) => Promise<OfficeRun>;
};

export function RunsPanel({
  accountId,
  administrator,
  actions,
  linkedRunId,
}: {
  accountId: string;
  administrator: boolean;
  actions: RunActions;
  linkedRunId?: string;
}) {
  const [run, setRun] = useState<OfficeRun | null>();
  const [duration, setDuration] = useState(15);
  const [custom, setCustom] = useState('');
  const [now, setNow] = useState(0);
  const [pending, setPending] = useState<keyof typeof pendingLabels>();
  const [error, setError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmCancel, setConfirmCancel] = useState<OfficeRun>();
  const [deadlineDraft, setDeadlineDraft] = useState<OfficeRun>();
  const [deadlineMinutes, setDeadlineMinutes] = useState('');
  const [reason, setReason] = useState('');
  const [terminalRuns, setTerminalRuns] = useState<RunDetail[]>([]);
  const activeId = useRef<string | undefined>(undefined);
  const endedId = useRef<string | undefined>(undefined);
  const refreshSequence = useRef(0);
  const saving = useRef(false);
  const invalidateRefresh = useCallback(() => {
    refreshSequence.current++;
  }, []);

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    try {
      const latest = await actions.load();
      if (sequence !== refreshSequence.current) return;
      if (activeId.current && activeId.current !== latest?.id) {
        endedId.current = activeId.current;
      }
      activeId.current = latest?.id;
      setRun(latest);
      const detailIds = [...new Set([endedId.current, linkedRunId])].filter(
        (id): id is string => !!id && id !== latest?.id,
      );
      if (detailIds.length) {
        const details = await Promise.allSettled(detailIds.map(actions.detail));
        if (sequence !== refreshSequence.current) return;
        setTerminalRuns(
          details.flatMap((detail) =>
            detail.status === 'fulfilled' && isTerminal(detail.value.run)
              ? [detail.value]
              : [],
          ),
        );
        const failure = details.find((detail) => detail.status === 'rejected');
        if (failure) throw failure.reason;
      }
      setRefreshError('');
    } catch (problem) {
      if (sequence !== refreshSequence.current) return;
      setRefreshError(
        problem instanceof ApiError && problem.status === 404
          ? 'This run could not be found.'
          : 'Could not refresh office runs. Reconnecting…',
      );
    }
  }, [actions, linkedRunId]);

  useEffect(() => {
    let refreshing = false;
    async function sync() {
      if (saving.current || refreshing) return;
      refreshing = true;
      try {
        await refresh();
      } finally {
        refreshing = false;
      }
    }
    void sync();
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void sync();
    }, 5000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    return () => {
      invalidateRefresh();
      window.clearInterval(poll);
      window.clearInterval(tick);
      window.removeEventListener('focus', sync);
      window.removeEventListener('online', sync);
    };
  }, [invalidateRefresh, refresh]);

  const requestRunId = run?.id;
  const requestActions = useMemo(
    () => (requestRunId ? actions.requests?.(requestRunId) : undefined),
    [requestRunId, actions],
  );

  const validCustom = validMinutes(custom);
  const selectedMinutes = validCustom ? Number(custom) : duration;

  async function mutate(
    action: keyof typeof pendingLabels,
    save: () => Promise<OfficeRun>,
    message: string,
  ) {
    if (saving.current) return;
    saving.current = true;
    invalidateRefresh();
    setPending(action);
    setError('');
    setNotice('');
    try {
      const updated = await save();
      if (isTerminal(updated)) {
        endedId.current = updated.id;
        activeId.current = undefined;
        setRun(null);
        setTerminalRuns((shown) => [
          { run: updated, shopping: null, requests: null },
          ...shown.filter(
            ({ run }) => run.id === linkedRunId && run.id !== updated.id,
          ),
        ]);
      } else {
        activeId.current = updated.id;
        setRun(updated);
      }
      setNotice(updated.status === 'cancelled' ? 'Run cancelled.' : message);
      setConfirmCancel(undefined);
      setDeadlineDraft(undefined);
      setReason('');
    } catch (problem) {
      if (
        action === 'announce' &&
        problem instanceof ApiError &&
        problem.status === 409
      ) {
        setNotice(
          'A colleague announced a run at the same time. Showing their run.',
        );
      } else if (
        problem instanceof ApiError &&
        [403, 404, 409].includes(problem.status)
      ) {
        setError(problem.message);
        setConfirmCancel(undefined);
        setDeadlineDraft(undefined);
        setReason('');
      } else {
        setError(
          action === 'announce'
            ? 'Could not announce the run. Check your connection and try again.'
            : 'Could not update the run. Check your connection and try again.',
        );
      }
    } finally {
      await refresh();
      saving.current = false;
      setPending(undefined);
    }
  }

  const remaining =
    run && run.status === 'accepting' && now
      ? Math.max(0, Math.ceil((new Date(run.closes_at).getTime() - now) / 1000))
      : 0;
  const isRunner = run?.runner_id === accountId;
  const canCancel = isRunner || administrator;
  const cancellation =
    canCancel && confirmCancel?.id === run?.id ? confirmCancel : undefined;
  const editingDeadline =
    deadlineDraft?.id === run?.id ? deadlineDraft : undefined;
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
      {refreshError && (
        <p role="alert" className="alert">
          {refreshError}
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
          {run.status === 'accepting' && isRunner && (
            <div className="stack">
              <div className="run-actions">
                {!editingDeadline && (
                  <Button
                    variant="secondary"
                    disabled={!!pending}
                    onClick={() => {
                      setDeadlineDraft(run);
                      setDeadlineMinutes('');
                    }}
                  >
                    Change closing time
                  </Button>
                )}
                <Button
                  variant="secondary"
                  disabled={!!pending}
                  onClick={() =>
                    void mutate(
                      'close',
                      () => actions.close(run),
                      'Requests closed.',
                    )
                  }
                >
                  {pending === 'close'
                    ? pendingLabels.close
                    : 'Close requests now'}
                </Button>
              </div>
              {editingDeadline && (
                <div className="run-action-form stack">
                  <TextField
                    label="Minutes from now (1–180)"
                    type="number"
                    min={1}
                    max={180}
                    step={1}
                    value={deadlineMinutes}
                    disabled={!!pending}
                    onChange={(event) => setDeadlineMinutes(event.target.value)}
                    error={
                      deadlineMinutes !== '' && !validMinutes(deadlineMinutes)
                        ? 'Enter a whole number from 1 to 180.'
                        : undefined
                    }
                  />
                  <div className="run-actions">
                    <Button
                      disabled={!!pending || !validMinutes(deadlineMinutes)}
                      onClick={() =>
                        void mutate(
                          'deadline',
                          () =>
                            actions.changeDeadline(
                              editingDeadline,
                              Number(deadlineMinutes),
                            ),
                          'Closing time updated.',
                        )
                      }
                    >
                      {pending === 'deadline'
                        ? pendingLabels.deadline
                        : 'Save closing time'}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={!!pending}
                      onClick={() => setDeadlineDraft(undefined)}
                    >
                      Keep closing time
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
          {run.status === 'shopping' && isRunner && run.shopping && (
            <section
              className="shopping-list stack"
              aria-labelledby="shopping-list-title"
            >
              <h4 id="shopping-list-title">Shopping list</h4>
              {shops.map((shop) => {
                const groups =
                  run.shopping?.filter((line) => line.shop === shop.id) ?? [];
                return (
                  <div key={shop.id} className="run-shop stack">
                    <h5>{shop.name}</h5>
                    {groups.length ? (
                      <ul className="run-lines">
                        {groups.map((line) => (
                          <li
                            key={JSON.stringify([
                              line.item_id,
                              line.coffee_choice,
                              line.note,
                            ])}
                          >
                            <details>
                              <summary>
                                {describeLine(line)}
                                {line.note && (
                                  <span className="run-line-note">
                                    {line.note}
                                  </span>
                                )}
                              </summary>
                              <ul>
                                {line.contributions.map((contribution) => (
                                  <li key={contribution.request_id}>
                                    {contribution.quantity} ×{' '}
                                    {contribution.name}
                                    {Object.entries(
                                      contribution.submitted_names,
                                    )
                                      .filter(([name]) => name !== line.name)
                                      .map(([name, quantity]) => (
                                        <span
                                          className="run-line-note"
                                          key={name}
                                        >
                                          Submitted as {quantity} × {name}
                                        </span>
                                      ))}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No items requested.</p>
                    )}
                  </div>
                );
              })}
              <Button
                disabled={!!pending}
                onClick={() =>
                  void mutate(
                    'collect',
                    () => actions.collect(run),
                    'Run collected.',
                  )
                }
              >
                {pending === 'collect'
                  ? pendingLabels.collect
                  : 'Everything collected'}
              </Button>
            </section>
          )}
          {requestActions && (
            <RequestPanel
              key={run.id}
              actions={requestActions}
              onConflict={(message) => {
                setNotice(message);
                if (!saving.current) void refresh();
              }}
              locked={run.status !== 'accepting'}
            />
          )}
          {canCancel && !cancellation && (
            <Button
              variant="secondary"
              disabled={!!pending}
              onClick={() => {
                setReason('');
                setConfirmCancel(run);
              }}
            >
              Cancel this run
            </Button>
          )}
          {cancellation && (
            <div className="run-action-form stack">
              <strong>Cancel this run?</strong>
              <p>The run will end and the office can start another one.</p>
              <TextField
                label="Optional reason"
                value={reason}
                disabled={!!pending}
                maxLength={500}
                onChange={(event) => setReason(event.target.value)}
              />
              <div className="run-actions">
                <Button
                  onClick={() =>
                    void mutate(
                      'cancel',
                      () =>
                        actions.cancel(
                          cancellation,
                          reason.trim() || undefined,
                        ),
                      'Run cancelled.',
                    )
                  }
                  disabled={!!pending}
                >
                  {pending === 'cancel'
                    ? pendingLabels.cancel
                    : 'Confirm cancellation'}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setConfirmCancel(undefined);
                    setReason('');
                  }}
                  disabled={!!pending}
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
              onClick={() =>
                void mutate(
                  'announce',
                  () => actions.announce(selectedMinutes),
                  'Your run is on. The request window has started.',
                )
              }
              disabled={!!pending || (custom !== '' && !validCustom)}
            >
              {pending === 'announce'
                ? pendingLabels.announce
                : `Announce a ${selectedMinutes}-minute run`}
            </Button>
          </div>
        </Postcard>
      ) : (
        <Postcard className="empty-run">
          <p>Checking for the office’s active run…</p>
        </Postcard>
      )}
      {terminalRuns.map((terminal) => (
        <Postcard
          key={terminal.run.id}
          className="terminal-run stack"
          aria-labelledby={`terminal-run-${terminal.run.id}`}
        >
          <div className="run-status">
            {terminal.run.status === 'collected' ? 'Collected' : 'Cancelled'}
          </div>
          <h3 id={`terminal-run-${terminal.run.id}`}>{terminal.run.title}</h3>
          <p>Runner: {terminal.run.runner_name}</p>
          {terminal.run.ended_at && (
            <p className="run-date">
              {new Intl.DateTimeFormat('en-GB', {
                timeZone: belgrade,
                dateStyle: 'full',
                timeStyle: 'short',
              }).format(new Date(terminal.run.ended_at))}
            </p>
          )}
          {terminal.run.cancelled_reason && (
            <p>{terminal.run.cancelled_reason}</p>
          )}
          {terminal.requests?.length === 0 && (
            <p>No requests were submitted.</p>
          )}
          {terminal.requests?.map((request) => (
            <details key={request.id} className="run-shop">
              <summary>{request.name}’s request</summary>
              <ul className="run-lines">
                {request.lines.map((line) => (
                  <li key={line.id}>
                    {describeLine(line)} ·{' '}
                    {shops.find((shop) => shop.id === line.shop)?.name}
                    {' · '}
                    {line.unit_price} RSD each
                    {line.note && (
                      <span className="run-line-note">{line.note}</span>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          ))}
          <a href={`?run=${encodeURIComponent(terminal.run.id)}`}>
            Link to this run
          </a>
        </Postcard>
      ))}
    </section>
  );
}
