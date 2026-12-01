import { useEffect, useState } from 'react';
import type { RequestInput, RequestSummary, ShopMenu } from './api';
import { TextField } from './design-system/TextField';
import { Button } from './design-system/Button';
import { Postcard } from './design-system/Postcard';

export type RequestActions = {
  menus: () => Promise<ShopMenu[]>;
  load: () => Promise<RequestSummary | null>;
  submit: (lines: RequestInput[]) => Promise<RequestSummary>;
};

export function RequestPanel({
  locked,
  actions,
}: {
  locked: boolean;
  actions: RequestActions;
}) {
  const [menus, setMenus] = useState<ShopMenu[]>([]);
  const [saved, setSaved] = useState<RequestSummary | null>();
  const [draft, setDraft] = useState<
    (RequestInput & { name: string; unit_price: string })[]
  >([]);
  const [itemId, setItemId] = useState('');
  const [choice, setChoice] = useState<'blend' | 'specialty'>('specialty');
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    let refreshing = false;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
        const [rows, request] = await Promise.all([
          actions.menus(),
          actions.load(),
        ]);
        if (live) {
          setMenus(rows);
          setSaved(request);
        }
      } catch {
        if (live) setError('Could not load your request. Refresh to retry.');
      } finally {
        refreshing = false;
      }
    }
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 5000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [actions]);
  const items = menus
    .flatMap((shop) => shop.items)
    .filter((item) => item.available && !item.retired);
  const item = items.find((row) => row.id === itemId) || items[0];
  const price = item
    ? item.kind === 'coffee'
      ? item[`${choice}_price`]
      : item.price
    : null;
  const total =
    saved?.estimated_total ||
    (
      draft.reduce(
        (sum, line) =>
          sum + Math.round(Number(line.unit_price) * 100) * line.quantity,
        0,
      ) / 100
    ).toFixed(2);
  async function submit() {
    setPending(true);
    setError('');
    try {
      setSaved(
        await actions.submit(
          draft.map(({ item_id, quantity, coffee_choice, note }) => ({
            item_id,
            quantity,
            coffee_choice,
            note,
          })),
        ),
      );
    } catch (problem) {
      setError(
        problem instanceof Error
          ? problem.message
          : 'Could not submit. Try again.',
      );
      try {
        setSaved(await actions.load());
        setMenus(await actions.menus());
      } catch {
        /* Preserve draft while reconnecting. */
      }
    } finally {
      setPending(false);
    }
  }
  return (
    <Postcard>
      <section className="stack" aria-label="Your request">
        <h3>{saved ? 'Submitted request' : 'Your request draft'}</h3>
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
        {locked && <p>Requests are closed for this run.</p>}
        {saved === undefined && !error && (
          <p role="status">Loading your request…</p>
        )}
        {(saved?.lines || draft).map((line, index) => (
          <div key={index}>
            <p>
              {line.quantity} × {line.name}
              {line.coffee_choice ? ` · ${line.coffee_choice}` : ''} ·{' '}
              {line.unit_price} RSD
            </p>
            {line.note && <p>{line.note}</p>}
            {!saved && (
              <Button
                variant="secondary"
                disabled={locked || pending}
                onClick={() =>
                  setDraft((rows) => rows.filter((_, i) => i !== index))
                }
              >
                Remove line {index + 1}
              </Button>
            )}
          </div>
        ))}
        <p>Estimated total: {total} RSD</p>
        {!saved && saved !== undefined && (
          <>
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                if (!item || !price) return;
                setDraft((rows) => [
                  ...rows,
                  {
                    item_id: item.id,
                    name: item.name,
                    unit_price: price,
                    quantity: Number(quantity),
                    coffee_choice: item.kind === 'coffee' ? choice : null,
                    note: note.trim(),
                  },
                ]);
                setNote('');
                setQuantity('1');
              }}
            >
              <fieldset className="stack" disabled={locked || pending}>
                <legend>Add an item</legend>
                <label className="field">
                  Item
                  <select
                    value={item?.id || ''}
                    onChange={(event) => {
                      setItemId(event.target.value);
                      setChoice('specialty');
                    }}
                  >
                    {menus.map((shop) => (
                      <optgroup key={shop.id} label={shop.name}>
                        {shop.items
                          .filter((row) => row.available && !row.retired)
                          .map((row) => (
                            <option key={row.id} value={row.id}>
                              {row.name}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                {item?.kind === 'coffee' && (
                  <label className="field">
                    Coffee choice
                    <select
                      value={choice}
                      onChange={(event) =>
                        setChoice(event.target.value as 'blend' | 'specialty')
                      }
                    >
                      <option value="specialty">Specialty</option>
                      <option value="blend">Blend</option>
                    </select>
                  </label>
                )}
                {price && <p>Displayed price: {price} RSD</p>}
                <TextField
                  label="Quantity"
                  type="number"
                  required
                  min="1"
                  max="2147483647"
                  step="1"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
                <TextField
                  label="Note"
                  maxLength={500}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                <Button type="submit" disabled={!item}>
                  Add line
                </Button>
              </fieldset>
            </form>
            <p>
              Drafts are not submitted. Prices are confirmed by the server when
              you submit.
            </p>
            <Button
              disabled={locked || pending || !draft.length}
              onClick={() => void submit()}
            >
              {pending ? 'Submitting…' : 'Submit request'}
            </Button>
          </>
        )}
      </section>
    </Postcard>
  );
}
