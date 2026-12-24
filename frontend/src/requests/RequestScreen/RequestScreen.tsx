import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, type OfficeRun } from '@/shared/api/api';
import type { RunActions } from '@/runs/RunsPanel/RunsPanel';
import { RequestPanel } from '@/requests/RequestPanel/RequestPanel';
import { RequestGrid } from '@/requests/RequestGrid/RequestGrid';
import { ScreenLink } from '@/shared/ScreenLink/ScreenLink';
import { navigate } from '@/shared/navigation/navigation';

/** The route identity, rather than the newest active run, owns this draft. */
export function RequestScreen({
  id,
  editing,
  actions,
  onSaved,
}: {
  id: string;
  editing: boolean;
  actions: RunActions;
  onSaved: (message: string) => void;
}) {
  const [run, setRun] = useState<OfficeRun>();
  const [error, setError] = useState('');
  const refreshRef = useRef<() => void>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const requestActions = useMemo(() => actions.requests?.(id), [actions, id]);
  useEffect(() => {
    let live = true;
    let version = 0;
    async function refresh() {
      const current = ++version;
      try {
        const detail = await actions.detail(id);
        if (live && current === version) {
          setRun(detail.run);
          setError('');
        }
      } catch (problem) {
        if (live && current === version) {
          setRun(undefined);
          setError(
            problem instanceof ApiError
              ? problem.message
              : 'Could not load this run. Return to Office runs or try again.',
          );
        }
      }
    }
    refreshRef.current = () => void refresh();
    void refresh();
    const poll = window.setInterval(() => void refresh(), 5000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      live = false;
      clearInterval(poll);
      clearInterval(tick);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [actions, id]);
  const locked =
    !run ||
    run.status !== 'accepting' ||
    new Date(run.closes_at).getTime() <= now;
  return (
    <section
      className="stack"
      aria-label={editing ? 'Edit request screen' : 'Choose items screen'}
    >
      <ScreenLink href="/runs">Office runs</ScreenLink>
      <h2>{editing ? 'Edit request' : 'Choose items'}</h2>
      {error && <p role="alert">{error}</p>}
      {!run && !error && <p role="status">Loading run…</p>}
      {run && (
        <>
          <h3>{run.title}</h3>
          <p>
            {run.status === 'cancelled'
              ? 'Cancelled'
              : run.status === 'collected'
                ? 'Collected'
                : locked
                  ? 'Requests closed · Shopping'
                  : 'Accepting requests'}
          </p>
          {run.cancelled_reason && <p>{run.cancelled_reason}</p>}
          <ScreenLink href={`/runs/${id}`}>
            View run details and your outcome
          </ScreenLink>
          {run.request_cards && (
            <p>
              Runner: {run.runner_name} · Closes{' '}
              {new Date(run.closes_at).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          )}
          {requestActions && run.request_cards && (
            <RequestGrid
              key={id}
              runId={id}
              refreshRun={() => refreshRef.current?.()}
              deadline={Date.parse(run.closes_at)}
              locked={locked}
              actions={requestActions}
            />
          )}
          {requestActions && !run.request_cards && (
            <RequestPanel
              key={`${id}:${editing}`}
              runId={id}
              mode={editing ? 'edit' : 'choose'}
              locked={locked}
              actions={requestActions}
              onSaved={(message) => {
                onSaved(message);
                navigate('/runs');
              }}
              onDiscard={() => navigate('/runs')}
            />
          )}
        </>
      )}
    </section>
  );
}
