import { RequestPanel, type RequestActions } from './RequestPanel';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  type OfficeRun,
  type RunDetail,
  type RunHistoryCursor,
  type RunHistoryPage,
} from './api';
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
  unavailable: 'Saving outcome…',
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

function outcomeSummary(
  status: OfficeRun['status'],
  quantity: number,
  unavailable: number,
) {
  if (status === 'collected') {
    return `${quantity - unavailable} collected · ${unavailable} unavailable`;
  }
  if (status === 'shopping') {
    return `${quantity - unavailable} to collect · ${unavailable} unavailable`;
  }
  return unavailable
    ? `${unavailable} unavailable of ${quantity} requested`
    : `${quantity} requested before cancellation`;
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
  linkedRunId,
  historyRevision,
}: {
  accountId: string;
  administrator: boolean;
  actions: RunActions;
  linkedRunId?: string;
  historyRevision?: number;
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
  const [unavailableDrafts, setUnavailableDrafts] = useState<
    Record<string, string>
  >({});
  const [terminalRuns, setTerminalRuns] = useState<RunDetail[]>([]);
  const [historyRuns, setHistoryRuns] = useState<OfficeRun[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyDetails, setHistoryDetails] = useState<
    Record<string, RunDetail>
  >({});
  const [expandedHistoryId, setExpandedHistoryId] = useState<string>();
  const [loadingHistoryDetailId, setLoadingHistoryDetailId] =
    useState<string>();
  const [historyDetailErrorId, setHistoryDetailErrorId] = useState<string>();
  const expandedHistory = useRef<string | undefined>(undefined);
  const historyCursor = useRef<RunHistoryCursor | null>(null);
  const historyRows = useRef<OfficeRun[]>([]);
  const historyRefresh = useRef(0);
  const activeId = useRef<string | undefined>(undefined);
  const endedId = useRef<string | undefined>(undefined);
  const refreshSequence = useRef(0);
  const saving = useRef(false);
  const invalidateRefresh = useCallback(() => {
    refreshSequence.current++;
    historyRefresh.current++;
  }, []);

  const loadLatestHistory = useCallback(async () => {
    const request = ++historyRefresh.current;
    const previousRows = historyRows.current;
    try {
      let page = await actions.history();
      const rows = [...page.runs];
      while (page.next_cursor && rows.length < previousRows.length) {
        page = await actions.history(page.next_cursor);
        rows.push(...page.runs);
      }
      if (
        request !== historyRefresh.current ||
        historyRows.current !== previousRows
      )
        return;
      historyRows.current = rows;
      setHistoryRuns(rows);
      historyCursor.current = page.next_cursor;
      setHistoryHasMore(!!page.next_cursor);
      setHistoryError('');
    } catch {
      if (request === historyRefresh.current)
        setHistoryError('Could not load run history. Try again.');
    } finally {
      if (request === historyRefresh.current) setHistoryLoading(false);
    }
  }, [actions]);

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    try {
      const latest = await actions.load();
      if (sequence !== refreshSequence.current) return;
      const endedActiveRun =
        !!activeId.current && activeId.current !== latest?.id;
      if (endedActiveRun) {
        endedId.current = activeId.current;
      }
      activeId.current = latest?.id;
      setRun(latest);
      const terminalIds = [endedId.current, linkedRunId];
      const detailIds = [
        ...new Set([...terminalIds, expandedHistory.current]),
      ].filter((id): id is string => !!id && id !== latest?.id);
      if (detailIds.length) {
        const details = await Promise.allSettled(detailIds.map(actions.detail));
        if (sequence !== refreshSequence.current) return;
        const terminalDetails = details.flatMap((detail) =>
          detail.status === 'fulfilled' && isTerminal(detail.value.run)
            ? [detail.value]
            : [],
        );
        setTerminalRuns(
          terminalDetails.filter(({ run }) => terminalIds.includes(run.id)),
        );
        if (terminalDetails.length)
          setHistoryDetails((current) => ({
            ...current,
            ...Object.fromEntries(
              terminalDetails.map((detail) => [detail.run.id, detail]),
            ),
          }));
        if (
          linkedRunId &&
          !expandedHistory.current &&
          terminalDetails.some(({ run }) => run.id === linkedRunId)
        ) {
          expandedHistory.current = linkedRunId;
          setExpandedHistoryId(linkedRunId);
        }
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

  const loadMoreHistory = useCallback(async () => {
    if (!historyCursor.current || historyLoadingMore) return;
    setHistoryLoadingMore(true);
    try {
      const page = await actions.history(historyCursor.current);
      const previousRows = historyRows.current;
      const existingIds = new Set(previousRows.map(({ id }) => id));
      const combined = [
        ...previousRows,
        ...page.runs.filter(({ id }) => !existingIds.has(id)),
      ];
      historyRows.current = combined;
      setHistoryRuns(combined);
      historyCursor.current = page.next_cursor;
      setHistoryHasMore(!!page.next_cursor);
      setHistoryError('');
    } catch {
      setHistoryError('Could not load more run history. Try again.');
    } finally {
      setHistoryLoadingMore(false);
    }
  }, [actions, historyLoadingMore]);

  useEffect(() => {
    let live = true;
    let refreshing = false;
    async function sync() {
      if (saving.current || refreshing) return;
      refreshing = true;
      try {
        await refresh();
        if (live) await loadLatestHistory();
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
      live = false;
      invalidateRefresh();
      window.clearInterval(poll);
      window.clearInterval(tick);
      window.removeEventListener('focus', sync);
      window.removeEventListener('online', sync);
    };
  }, [historyRevision, invalidateRefresh, loadLatestHistory, refresh]);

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
        await loadLatestHistory();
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

  async function toggleHistoryDetails(id: string) {
    if (expandedHistoryId === id) {
      expandedHistory.current = undefined;
      setExpandedHistoryId(undefined);
      return;
    }
    expandedHistory.current = id;
    setExpandedHistoryId(id);
    setHistoryDetailErrorId(undefined);
    setLoadingHistoryDetailId(id);
    try {
      const detail = await actions.detail(id);
      setHistoryDetails((current) => ({ ...current, [id]: detail }));
    } catch {
      setHistoryDetailErrorId(id);
    } finally {
      setLoadingHistoryDetailId(undefined);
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
                                <span className="run-line-note">
                                  {line.unavailable_quantity} unavailable ·{' '}
                                  {line.collect_quantity} to collect
                                </span>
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
                                    <span className="run-line-note">
                                      {contribution.unavailable_quantity}{' '}
                                      unavailable ·{' '}
                                      {contribution.collect_quantity} to collect
                                    </span>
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
                                    <ul className="run-lines">
                                      {contribution.lines.map((requestLine) => {
                                        const quantity =
                                          unavailableDrafts[requestLine.id] ??
                                          String(
                                            requestLine.unavailable_quantity,
                                          );
                                        const validUnavailable =
                                          quantity !== '' &&
                                          Number.isInteger(Number(quantity)) &&
                                          Number(quantity) >= 0 &&
                                          Number(quantity) <=
                                            requestLine.quantity;
                                        return (
                                          <li key={requestLine.id}>
                                            <span>
                                              {requestLine.quantity} ×{' '}
                                              {requestLine.name}
                                            </span>
                                            <TextField
                                              label={`Unavailable quantity for ${requestLine.name} requested by ${contribution.name}`}
                                              type="number"
                                              min={0}
                                              max={requestLine.quantity}
                                              step={1}
                                              value={quantity}
                                              disabled={!!pending}
                                              onChange={(event) =>
                                                setUnavailableDrafts(
                                                  (drafts) => ({
                                                    ...drafts,
                                                    [requestLine.id]:
                                                      event.target.value,
                                                  }),
                                                )
                                              }
                                              error={
                                                validUnavailable
                                                  ? undefined
                                                  : `Enter a whole number from 0 to ${requestLine.quantity}.`
                                              }
                                            />
                                            <Button
                                              variant="secondary"
                                              aria-label={`Save unavailable quantity for ${requestLine.name} requested by ${contribution.name}`}
                                              disabled={
                                                !!pending || !validUnavailable
                                              }
                                              onClick={() => {
                                                setUnavailableDrafts(
                                                  (drafts) => {
                                                    const next = { ...drafts };
                                                    delete next[requestLine.id];
                                                    return next;
                                                  },
                                                );
                                                void mutate(
                                                  'unavailable',
                                                  () =>
                                                    actions.setUnavailable(
                                                      run,
                                                      contribution.request_id,
                                                      requestLine.id,
                                                      Number(quantity),
                                                    ),
                                                  'Unavailable quantity saved.',
                                                );
                                              }}
                                            >
                                              {pending === 'unavailable'
                                                ? pendingLabels.unavailable
                                                : 'Save unavailable quantity'}
                                            </Button>
                                          </li>
                                        );
                                      })}
                                    </ul>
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
      <section
        className="stack run-history"
        aria-labelledby="run-history-title"
      >
        <h2 id="run-history-title">Run history</h2>
        {historyError && (
          <p role="alert" className="alert">
            {historyError}
          </p>
        )}
        {historyLoading && historyRuns.length === 0 && (
          <p role="status">Loading run history…</p>
        )}
        {!historyLoading && historyRuns.length === 0 && !historyError && (
          <p>No completed or cancelled runs yet.</p>
        )}
        {historyRuns.map((historyRun) => {
          const detail =
            loadingHistoryDetailId !== historyRun.id &&
            historyDetailErrorId !== historyRun.id
              ? historyDetails[historyRun.id]
              : undefined;
          const expanded = expandedHistoryId === historyRun.id;
          return (
            <Postcard
              key={historyRun.id}
              className="terminal-run stack"
              aria-labelledby={`history-run-${historyRun.id}`}
            >
              <div className="run-status">
                {historyRun.status === 'collected' ? 'Collected' : 'Cancelled'}
              </div>
              <h3 id={`history-run-${historyRun.id}`}>{historyRun.title}</h3>
              <p>Runner: {historyRun.runner_name}</p>
              {historyRun.ended_at && (
                <p className="run-date">
                  {new Intl.DateTimeFormat('en-GB', {
                    timeZone: belgrade,
                    dateStyle: 'full',
                    timeStyle: 'short',
                  }).format(new Date(historyRun.ended_at))}
                </p>
              )}
              {historyRun.cancelled_reason && (
                <p>{historyRun.cancelled_reason}</p>
              )}
              <Button
                variant="secondary"
                aria-expanded={expanded}
                disabled={loadingHistoryDetailId === historyRun.id}
                onClick={() => void toggleHistoryDetails(historyRun.id)}
              >
                {loadingHistoryDetailId === historyRun.id
                  ? 'Loading run details…'
                  : expanded
                    ? 'Hide details'
                    : 'Show details'}
              </Button>
              <a href={`?run=${encodeURIComponent(historyRun.id)}`}>
                Link to this run
              </a>
              {historyDetailErrorId === historyRun.id && (
                <p role="alert" className="alert">
                  Could not load this run’s details. Try again.
                </p>
              )}
              {expanded && detail && (
                <div className="stack">
                  {detail.shopping && detail.shopping.length > 0 && (
                    <section
                      className="run-shop stack"
                      aria-label="Run outcome"
                    >
                      <h4>Shopping outcome</h4>
                      <ul className="run-lines">
                        {detail.shopping.map((line, index) => (
                          <li key={`${line.item_id}-${index}`}>
                            {line.quantity} × {line.name} ·{' '}
                            {shops.find((shop) => shop.id === line.shop)?.name}
                            <span className="run-line-note">
                              {outcomeSummary(
                                historyRun.status,
                                line.quantity,
                                line.unavailable_quantity,
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {detail.requests?.length === 0 && (
                    <p>No requests were submitted.</p>
                  )}
                  {detail.requests?.map((savedRequest) => (
                    <details key={savedRequest.id} className="run-shop">
                      <summary>{savedRequest.name}’s request</summary>
                      <ul className="run-lines">
                        {savedRequest.lines.map((line) => (
                          <li key={line.id}>
                            {describeLine(line)} ·{' '}
                            {shops.find((shop) => shop.id === line.shop)?.name}
                            {' · '}
                            {line.unit_price} RSD each
                            {historyRun.status === 'collected' ||
                            line.unavailable_quantity > 0 ? (
                              <span className="run-line-note">
                                {outcomeSummary(
                                  historyRun.status,
                                  line.quantity,
                                  line.unavailable_quantity,
                                )}
                              </span>
                            ) : null}
                            {line.note && (
                              <span className="run-line-note">{line.note}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ))}
                </div>
              )}
            </Postcard>
          );
        })}
        {historyHasMore && (
          <Button
            variant="secondary"
            disabled={historyLoadingMore}
            onClick={() => void loadMoreHistory()}
          >
            {historyLoadingMore ? 'Loading more…' : 'Load more'}
          </Button>
        )}
      </section>
      {terminalRuns.map(
        (terminal) =>
          !historyRuns.some(({ id }) => id === terminal.run.id) && (
            <Postcard
              key={terminal.run.id}
              className="terminal-run stack"
              aria-labelledby={`terminal-run-${terminal.run.id}`}
            >
              <div className="run-status">
                {terminal.run.status === 'collected'
                  ? 'Collected'
                  : 'Cancelled'}
              </div>
              <h3 id={`terminal-run-${terminal.run.id}`}>
                {terminal.run.title}
              </h3>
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
                        {terminal.run.status === 'collected' ||
                        line.unavailable_quantity > 0 ? (
                          <span className="run-line-note">
                            {outcomeSummary(
                              terminal.run.status,
                              line.quantity,
                              line.unavailable_quantity,
                            )}
                          </span>
                        ) : null}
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
          ),
      )}
    </section>
  );
}
