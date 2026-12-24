import {
  RequestPanel,
  type RequestActions,
} from '@/requests/RequestPanel/RequestPanel';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  type OfficeRun,
  type RunDetail,
  type RunHistoryCursor,
  type RunHistoryPage,
} from '@/shared/api/api';
import { Button } from '@/design-system/Button/Button';
import { Postcard } from '@/design-system/Postcard/Postcard';
import { TextField } from '@/design-system/TextField/TextField';
import { ShopList } from '@/runs/ShopList/ShopList';

import { ScreenLink } from '@/shared/ScreenLink/ScreenLink';
import { navigate } from '@/shared/navigation/navigation';
import { useVisitDraft } from '@/shared/drafts/drafts';
const belgrade = 'Europe/Belgrade';
const pendingLabels = {
  announce: 'Announcing…',
  deadline: 'Saving closing time…',
  close: 'Closing requests…',
  collect: 'Marking collected…',
  cancel: 'Cancelling…',
  unavailable: 'Saving outcome…',
};

function isTerminal(run: OfficeRun) {
  return run.status === 'collected' || run.status === 'cancelled';
}

function validMinutes(value: string) {
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 180;
}

export type RunActions = {
  requests?: (id: string) => RequestActions;
  load: () => Promise<OfficeRun | null>;
  history: (cursor?: RunHistoryCursor) => Promise<RunHistoryPage>;
  announce: (minutes: number) => Promise<OfficeRun>;
  detail: (id: string) => Promise<RunDetail>;
  changeDeadline: (run: OfficeRun, minutes: number) => Promise<OfficeRun>;
  close: (run: OfficeRun) => Promise<OfficeRun>;
  collect: (run: OfficeRun) => Promise<OfficeRun>;
  cancel: (run: OfficeRun, reason?: string) => Promise<OfficeRun>;
  setUnavailable: (
    run: OfficeRun,
    requestId: string,
    lineId: string,
    quantity: number,
  ) => Promise<OfficeRun>;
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
  const [now, setNow] = useState(() => Date.now());
  const [pending, setPending] = useState<keyof typeof pendingLabels>();
  const [error, setError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [notice, setNotice] = useState('');
  const [forms, setForms] = useVisitDraft<
    Record<
      string,
      {
        deadline?: OfficeRun;
        minutes?: string;
        cancellation?: OfficeRun;
        reason?: string;
      }
    >
  >(`run-forms:${accountId}`);
  const form = forms?.[run?.id ?? ''] ?? {};
  const deadlineDraft = form.deadline;
  const deadlineMinutes = form.minutes ?? '';
  const confirmCancel = form.cancellation;
  const reason = form.reason ?? '';
  function updateForm(patch: Partial<typeof form>) {
    if (!run) return;
    setForms((previous) => {
      const next = {
        ...previous,
        [run.id]: { ...previous?.[run.id], ...patch },
      };
      if (
        Object.values(next[run.id]).every(
          (value) => value === undefined || value === '',
        )
      )
        delete next[run.id];
      return Object.keys(next).length ? next : undefined;
    });
  }
  const setDeadlineDraft = (deadline: OfficeRun | undefined) =>
    updateForm({ deadline });
  const setDeadlineMinutes = (minutes: string) => updateForm({ minutes });
  const setConfirmCancel = (cancellation: OfficeRun | undefined) =>
    updateForm({ cancellation });
  const setReason = (reason: string) => updateForm({ reason });
  const [storedUnavailable, setUnavailableDrafts] = useVisitDraft<
    Record<string, Record<string, string>>
  >(`shopping:${accountId}`);
  const unavailableDrafts = storedUnavailable?.[run?.id ?? ''] ?? {};
  function updateUnavailable(
    runId: string,
    change: (lines: Record<string, string>) => Record<string, string>,
  ) {
    setUnavailableDrafts((previous) => {
      const lines = change(previous?.[runId] ?? {});
      const next = { ...previous };
      if (Object.keys(lines).length) next[runId] = lines;
      else delete next[runId];
      return Object.keys(next).length ? next : undefined;
    });
  }
  const clearUnavailable = useRef(setUnavailableDrafts);
  useEffect(() => {
    clearUnavailable.current = setUnavailableDrafts;
  });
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
      setRun(latest);
      if (latest?.status !== 'shopping') clearUnavailable.current(undefined);
      setRefreshError('');
    } catch (problem) {
      if (sequence !== refreshSequence.current) return;
      setRefreshError(
        problem instanceof ApiError && problem.status === 404
          ? 'This run could not be found.'
          : 'Could not refresh office runs. Reconnecting…',
      );
    }
  }, [actions]);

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

  const deadline =
    run?.status === 'accepting' ? Date.parse(run.closes_at) : undefined;
  // The deadline can fall between countdown ticks.
  useEffect(() => {
    if (deadline === undefined) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.max(0, deadline - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [deadline]);

  const requestRunId = run?.id;
  const requestActions = useMemo(
    () => (requestRunId ? actions.requests?.(requestRunId) : undefined),
    [requestRunId, actions],
  );

  async function mutate(
    action: keyof typeof pendingLabels,
    save: () => Promise<OfficeRun>,
    message: string,
    onSaved?: () => void,
  ) {
    if (saving.current) return;
    saving.current = true;
    invalidateRefresh();
    setPending(action);
    setError('');
    setNotice('');
    try {
      const updated = await save();
      setRun((previous) =>
        isTerminal(updated)
          ? null
          : { ...updated, shopping: updated.shopping ?? previous?.shopping },
      );
      setNotice(updated.status === 'cancelled' ? 'Run cancelled.' : message);
      if (isTerminal(updated)) setUnavailableDrafts(undefined);
      else onSaved?.();
      if (isTerminal(updated))
        setForms((previous) => {
          const next = { ...previous };
          delete next[updated.id];
          return Object.keys(next).length ? next : undefined;
        });
      else if (action === 'deadline')
        updateForm({ deadline: undefined, minutes: undefined });
      if (isTerminal(updated)) navigate(`/runs/${updated.id}`);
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
    deadline !== undefined && now
      ? Math.max(0, Math.ceil((deadline - now) / 1000))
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
      {new URLSearchParams(window.location.search).get('announced') ===
        run?.id &&
        run && (
          <p role="status">Your run is on. The request window has started.</p>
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
                      onClick={() => {
                        setDeadlineDraft(undefined);
                        setDeadlineMinutes('');
                      }}
                    >
                      Keep closing time
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
          {run.status === 'accepting' && isRunner && run.shopping && (
            <ShopList
              lines={run.shopping}
              notice={`Requests still open — list may change until ${closeTime}`}
            />
          )}
          {run.status === 'shopping' && isRunner && run.shopping && (
            <>
              <ShopList
                lines={run.shopping}
                editing={{
                  drafts: unavailableDrafts,
                  pending,
                  onChange: (lineId, value) =>
                    updateUnavailable(run.id, (lines) => ({
                      ...lines,
                      [lineId]: value,
                    })),
                  onSave: (requestId, lineId, quantity) =>
                    void mutate(
                      'unavailable',
                      () =>
                        actions.setUnavailable(
                          run,
                          requestId,
                          lineId,
                          quantity,
                        ),
                      'Unavailable quantity saved.',
                      () =>
                        updateUnavailable(run.id, (lines) => {
                          const next = { ...lines };
                          delete next[lineId];
                          return next;
                        }),
                    ),
                  onDiscard: () => updateUnavailable(run.id, () => ({})),
                }}
              />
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
            </>
          )}
          {requestActions && (
            <RequestPanel
              key={run.id}
              mode="summary"
              expandRequestLink={!pending && !editingDeadline && !cancellation}
              runId={run.id}
              onSaved={(message) => setNotice(message)}
              actions={requestActions}
              onConflict={(message) => {
                setNotice(message);
                if (!saving.current) void refresh();
              }}
              locked={deadline === undefined || deadline <= now}
            />
          )}
          {canCancel && !cancellation && (
            <Button
              variant="secondary"
              disabled={!!pending}
              onClick={() => {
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
            <ScreenLink href="/runs/announce">Announce a run</ScreenLink>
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
