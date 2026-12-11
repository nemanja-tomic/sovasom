import { useVisitDraft } from '@/shared/drafts/drafts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type RunDetail, type OfficeRun } from '@/shared/api/api';
import type { RunActions } from '@/runs/RunsPanel/RunsPanel';
import { RunDetails } from '@/runs/RunScreens/RunScreens';
import { ScreenLink } from '@/shared/ScreenLink/ScreenLink';
import { navigate } from '@/shared/navigation/navigation';
import { Button } from '@/design-system/Button/Button';
import { TextField } from '@/design-system/TextField/TextField';
const shops = [
  { id: 'coffee', name: 'Coffee shop' },
  { id: 'bakery', name: 'Bakery' },
];
const pendingLabels = {
  collect: 'Marking collected…',
  unavailable: 'Saving outcome…',
};
function describeLine(line: {
  quantity: number;
  name: string;
  coffee_choice: string | null;
}) {
  return `${line.quantity} × ${line.name}${line.coffee_choice ? ` · ${line.coffee_choice}` : ''}`;
}
export function ShoppingScreen(props: {
  id: string;
  accountId: string;
  administrator: boolean;
  actions: Pick<RunActions, 'detail' | 'collect' | 'setUnavailable'>;
}) {
  return (
    <Shopping
      key={`${props.id}:${props.accountId}:${props.administrator}`}
      {...props}
    />
  );
}
function Shopping({
  id,
  accountId,
  administrator,
  actions,
}: {
  id: string;
  accountId: string;
  administrator: boolean;
  actions: Pick<RunActions, 'detail' | 'collect' | 'setUnavailable'>;
}) {
  const [detail, setDetail] = useState<RunDetail>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState('');
  const [storedUnavailable, setUnavailableDrafts] = useVisitDraft<
    Record<string, string>
  >(`shopping:${accountId}:${id}`);
  const unavailableDrafts = storedUnavailable ?? {};
  const sequence = useRef(0);
  const live = useRef(true);
  const revision = useRef(-1);
  const terminal = useRef(false);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const value = await actions.detail(id);
      if (
        !live.current ||
        request !== sequence.current ||
        terminal.current ||
        value.run.revision < revision.current
      )
        return;
      revision.current = value.run.revision;
      if (value.run.status === 'collected' || value.run.status === 'cancelled')
        terminal.current = true;
      setDetail(value);
    } catch (problem) {
      if (live.current && request === sequence.current) {
        setDetail(undefined);
        setError(
          problem instanceof ApiError
            ? problem.message
            : 'Could not load this run. Check your connection and try again.',
        );
      }
    }
  }, [id, actions]);
  useEffect(() => {
    live.current = true;
    void Promise.resolve().then(refresh);
    const timer = window.setInterval(() => void refresh(), 5000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      live.current = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [refresh]);
  async function mutate(
    kind: string,
    operation: () => Promise<OfficeRun>,
    message: string,
    lineId?: string,
  ) {
    if (pending) return;
    sequence.current++;
    setPending(kind);
    setError('');
    setNotice('');
    try {
      const updated = await operation();
      if (!live.current || terminal.current) return;
      revision.current = Math.max(revision.current, updated.revision);
      if (updated.status === 'collected' || updated.status === 'cancelled') {
        terminal.current = true;
        setUnavailableDrafts(undefined);
        setDetail(undefined);
        navigate(`/runs/${id}`);
        return;
      }
      if (lineId)
        setUnavailableDrafts((drafts) => {
          const next = { ...drafts };
          delete next[lineId];
          return Object.keys(next).length ? next : undefined;
        });
      if (updated.shopping)
        setDetail({ run: updated, shopping: updated.shopping, requests: null });
      setNotice(message);
      await refresh();
    } catch (problem) {
      if (live.current) {
        setError(
          problem instanceof ApiError
            ? problem.message
            : 'Could not save. Check your connection and try again.',
        );
        await refresh();
      }
    } finally {
      if (live.current) setPending('');
    }
  }
  if (
    detail &&
    (detail.run.status === 'collected' || detail.run.status === 'cancelled')
  )
    return (
      <RunDetails id={id} administrator={administrator} load={actions.detail} />
    );
  const run = detail?.run;
  const allowed = run?.status === 'shopping' && run.runner_id === accountId;
  return (
    <section className="stack" aria-label="Runner’s list">
      <ScreenLink href="/runs">Office runs</ScreenLink>
      <h2>Runner’s list</h2>
      {error && (
        <p role="alert">
          {error}{' '}
          <Button
            onClick={() => {
              setError('');
              void refresh();
            }}
          >
            Try again
          </Button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {Object.keys(unavailableDrafts).length > 0 && (
        <Button
          variant="secondary"
          disabled={!!pending}
          onClick={() => setUnavailableDrafts(undefined)}
        >
          Discard unavailable quantity changes
        </Button>
      )}
      {!detail && !error && <p role="status">Loading Runner’s list…</p>}
      {run && !allowed && (
        <p>
          {run.status === 'accepting'
            ? 'Requests are still open. The Runner’s list becomes available during Shopping.'
            : 'Only this run’s runner can use the Runner’s list during Shopping.'}
        </p>
      )}
      {allowed && detail && (
        <>
          <h3>{run.title}</h3>
          <section
            className="shopping-list stack"
            aria-labelledby="shopping-list-title"
          >
            <h4 id="shopping-list-title">Shopping list</h4>
            {shops.map((shop) => {
              const groups =
                detail.shopping?.filter((line) => line.shop === shop.id) ?? [];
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
                                  {contribution.quantity} × {contribution.name}
                                  <span className="run-line-note">
                                    {contribution.unavailable_quantity}{' '}
                                    unavailable ·{' '}
                                    {contribution.collect_quantity} to collect
                                  </span>
                                  {Object.entries(contribution.submitted_names)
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
                                                requestLine.id,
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
        </>
      )}
    </section>
  );
}
