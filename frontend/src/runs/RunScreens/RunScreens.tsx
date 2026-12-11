import { useEffect, useState } from 'react';
import {
  ApiError,
  type RunDetail,
  type RunHistoryCursor,
  type RunHistoryPage,
} from '@/shared/api/api';
import { ScreenLink } from '@/shared/ScreenLink/ScreenLink';
import { Postcard } from '@/design-system/Postcard/Postcard';
import { Button } from '@/design-system/Button/Button';

export function RunHistory({
  administrator,
  load,
}: {
  administrator: boolean;
  load: (cursor?: RunHistoryCursor) => Promise<RunHistoryPage>;
}) {
  if (!administrator)
    return (
      <p>
        Only office administrators can browse Run history.{' '}
        <ScreenLink href="/runs">Office runs</ScreenLink>
      </p>
    );
  return <HistoryList load={load} />;
}

function HistoryList({
  load,
}: {
  load: (cursor?: RunHistoryCursor) => Promise<RunHistoryPage>;
}) {
  const [page, setPage] = useState<RunHistoryPage>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    load()
      .then((value) => {
        if (live) {
          setPage(value);
          setError('');
        }
      })
      .catch(() => {
        if (live) setError('Could not load run history. Try again.');
      });
    return () => {
      live = false;
    };
  }, [load, retry]);
  async function more() {
    if (!page?.next_cursor) return;
    setPending(true);
    try {
      const next = await load(page.next_cursor);
      setPage({
        runs: [...page.runs, ...next.runs],
        next_cursor: next.next_cursor,
      });
      setError('');
    } catch {
      setError('Could not load more run history. Try again.');
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="stack" aria-label="Run history">
      {error && (
        <p role="alert">
          {error}{' '}
          <Button onClick={() => (page ? void more() : setRetry((v) => v + 1))}>
            Try again
          </Button>
        </p>
      )}
      {!page && !error && <p role="status">Loading run history…</p>}
      {page?.runs.length === 0 && <p>No runs have ended yet.</p>}
      {page?.runs.map((run) => (
        <Postcard key={run.id}>
          <p>{run.status === 'collected' ? 'Collected' : 'Cancelled'}</p>
          <h2>
            <ScreenLink href={`/runs/${run.id}`}>{run.title}</ScreenLink>
          </h2>
          <p>Runner: {run.runner_name}</p>
          {run.cancelled_reason && <p>{run.cancelled_reason}</p>}
          {run.ended_at && (
            <p>{new Date(run.ended_at).toLocaleString('en-GB')}</p>
          )}
        </Postcard>
      ))}
      {page?.next_cursor && (
        <Button disabled={pending} onClick={() => void more()}>
          {pending ? 'Loading more…' : 'Load more'}
        </Button>
      )}
    </section>
  );
}

export function RunDetails({
  id,
  administrator,
  load,
}: {
  id: string;
  administrator: boolean;
  load: (id: string) => Promise<RunDetail>;
}) {
  // Permission changes discard the complete mounted view and invalidate pending responses.
  return (
    <Details
      key={`${id}:${administrator}`}
      id={id}
      administrator={administrator}
      load={load}
    />
  );
}
function Details({
  id,
  administrator,
  load,
}: {
  id: string;
  administrator: boolean;
  load: (id: string) => Promise<RunDetail>;
}) {
  const [detail, setDetail] = useState<RunDetail>();
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        const value = await load(id);
        if (live) {
          setDetail(value);
          setError('');
        }
      } catch (problem) {
        if (live) {
          setDetail(undefined);
          setError(
            problem instanceof ApiError
              ? problem.message
              : 'Could not load this run. Try again.',
          );
        }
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
  }, [id, load]);
  return (
    <section className="stack" aria-label="Run details">
      <ScreenLink href="/runs">Office runs</ScreenLink>
      {error && <p role="alert">{error}</p>}
      {!detail && !error && <p role="status">Loading run details…</p>}
      {detail && (
        <Postcard className="stack">
          <h2>{detail.run.title}</h2>
          <p>
            {detail.run.status === 'collected'
              ? 'Collected'
              : detail.run.status === 'cancelled'
                ? 'Cancelled'
                : detail.run.status === 'shopping'
                  ? 'Shopping'
                  : 'Accepting requests'}
          </p>
          <p>Runner: {detail.run.runner_name}</p>
          <p>
            {new Date(
              detail.run.ended_at ?? detail.run.closes_at,
            ).toLocaleString('en-GB', { timeZone: 'Europe/Belgrade' })}
          </p>
          {detail.run.cancelled_reason && <p>{detail.run.cancelled_reason}</p>}
          {detail.requests?.length === 0 && (
            <p>
              {administrator
                ? 'No requests were submitted.'
                : 'You did not submit a request for this run.'}
            </p>
          )}
          {detail.requests?.map((request) => (
            <section key={request.id}>
              <h3>
                {administrator ? `${request.name}’s request` : 'Your request'}
              </h3>
              <ul>
                {request.lines.map((line) => (
                  <li key={line.id}>
                    {line.quantity} × {line.name}
                    {line.coffee_choice && ` · ${line.coffee_choice}`} ·{' '}
                    {line.unit_price} RSD each{line.note && <p>{line.note}</p>}
                    <p>
                      {line.unavailable_quantity} unavailable
                      {detail.run.status === 'collected' &&
                        ` · ${line.quantity - line.unavailable_quantity} collected`}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </Postcard>
      )}
    </section>
  );
}
