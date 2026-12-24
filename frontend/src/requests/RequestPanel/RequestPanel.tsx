import { useEffect, useRef, useState } from 'react';
import { ScreenLink } from '@/shared/ScreenLink/ScreenLink';
import { useVisitDraft } from '@/shared/drafts/drafts';
import {
  ApiError,
  type RequestEditLine,
  type RequestInput,
  type RequestSummary,
  type ShopMenu,
} from '@/shared/api/api';
import { TextField } from '@/design-system/TextField/TextField';
import { Button } from '@/design-system/Button/Button';
import { Postcard } from '@/design-system/Postcard/Postcard';

export type RequestActions = {
  menus: () => Promise<ShopMenu[]>;
  load: () => Promise<RequestSummary | null>;
  submit: (lines: RequestInput[]) => Promise<RequestSummary>;
  edit: (
    saved: RequestSummary,
    lines: RequestEditLine[],
  ) => Promise<RequestSummary>;
  withdraw: (saved: RequestSummary) => Promise<void>;
};

type DraftLine = RequestInput & {
  key: string;
  lineId?: string;
  name: string;
  unit_price: string;
  unavailable_quantity?: number;
};

const maxQuantity = 2147483647;
const maxLines = 200;

function requestInput({
  item_id,
  quantity,
  note,
  coffee_choice,
}: DraftLine): RequestInput {
  return { item_id, quantity, note, coffee_choice };
}

function draftTotal(lines: DraftLine[]) {
  const cents = lines.reduce(
    (sum, line) =>
      sum +
      BigInt(Math.round(Number(line.unit_price) * 100)) * BigInt(line.quantity),
    0n,
  );
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}

export function RequestPanel({
  locked,
  actions,
  onConflict,
  mode = 'choose',
  expandRequestLink = false,
  runId = 'standalone',
  onSaved,
  onDiscard,
}: {
  expandRequestLink?: boolean;
  mode?: 'summary' | 'choose' | 'edit';
  runId?: string;
  onSaved?: (message: string) => void;
  onDiscard?: () => void;
  locked: boolean;
  actions: RequestActions;
  onConflict?: (message: string) => void;
}) {
  const [menus, setMenus] = useState<ShopMenu[]>([]);
  const [saved, setSaved] = useState<RequestSummary | null>();
  const [storedDraft, setStoredDraft] = useVisitDraft<DraftLine[]>(
    `request:${runId}:lines`,
  );
  const draft = storedDraft ?? [];
  const setDraft = (next: DraftLine[] | ((rows: DraftLine[]) => DraftLine[])) =>
    setStoredDraft((previous) =>
      typeof next === 'function' ? next(previous ?? []) : next,
    );
  const [editing, setEditing] = useVisitDraft<RequestSummary>(
    `request:${runId}:base`,
  );
  const initialized = useRef(false);
  const [confirming, setConfirming] = useState<RequestSummary>();
  const [requestError, setRequestError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const mutation = useRef({ version: 0, pending: false });
  const [fields, setFields] = useVisitDraft<{
    itemId: string;
    choice: 'blend' | 'specialty';
    quantity: string;
    note: string;
  }>(`request:${runId}:fields`);
  const {
    itemId = '',
    choice = 'specialty',
    quantity = '1',
    note = '',
  } = fields ?? {};
  const updateFields = (patch: Partial<NonNullable<typeof fields>>) =>
    setFields((previous) => ({
      itemId: itemId || item?.id || '',
      choice,
      quantity,
      note,
      ...previous,
      ...patch,
    }));
  const setItemId = (itemId: string) => updateFields({ itemId });
  const setChoice = (choice: 'blend' | 'specialty') => updateFields({ choice });
  const setQuantity = (quantity: string) => updateFields({ quantity });
  const setNote = (note: string) => updateFields({ note });
  function clearDraft() {
    setStoredDraft(undefined);
    setEditing(undefined);
    setFields(undefined);
  }
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    let refreshing = false;
    async function refresh() {
      if (refreshing || mutation.current.pending) return;
      refreshing = true;
      const version = mutation.current.version;
      try {
        const [rows, request] = await Promise.all([
          actions.menus(),
          actions.load(),
        ]);
        if (live && mutation.current.version === version) {
          setMenus(rows);
          setSaved(request);
          setRequestError('');
          if (
            !initialized.current &&
            mode === 'edit' &&
            request &&
            !editing &&
            storedDraft === undefined &&
            !fields
          ) {
            initialized.current = true;
            setStoredDraft(
              request.lines.map((line) => ({
                ...line,
                key: line.id,
                lineId: line.id,
              })),
            );
            setEditing(request);
          }
        }
      } catch {
        if (live && mutation.current.version === version)
          setRequestError('Could not load your request. Refresh to retry.');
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
    // Draft setters belong to the visit; polling must not restart on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions, mode]);
  const items = menus
    .flatMap((shop) => shop.items)
    .filter((item) => item.available && !item.retired);
  const item = itemId ? items.find((row) => row.id === itemId) : items[0];
  const price = item
    ? item.kind === 'coffee'
      ? item[`${choice}_price`]
      : item.price
    : null;
  const closed = locked || blocked;
  const linkClass = expandRequestLink && !pending ? 'request-link' : undefined;
  const sameVersion = (base: RequestSummary) =>
    base.id === saved?.id && base.revision === saved.revision;
  const stale =
    (!editing &&
      saved != null &&
      (storedDraft !== undefined || fields !== undefined)) ||
    (editing && !sameVersion(editing)) ||
    (confirming && !sameVersion(confirming));
  const showingDraft =
    mode !== 'summary' &&
    (Boolean(editing) || storedDraft !== undefined || Boolean(fields));
  const isEditing = !!editing && !stale && !closed && mode !== 'summary';
  const adding =
    mode !== 'summary' && ((saved === null && !editing) || isEditing);
  const draftLines = draft.map((line) => {
    if (line.lineId) return line;
    const current = items.find((row) => row.id === line.item_id);
    const currentPrice =
      current &&
      (line.coffee_choice
        ? current[`${line.coffee_choice}_price`]
        : current.price);
    return current && currentPrice
      ? { ...line, name: current.name, unit_price: currentPrice }
      : line;
  });
  const lines =
    saved && !showingDraft && !isEditing
      ? saved.lines.map((line) => ({ ...line, key: line.id, lineId: line.id }))
      : draftLines;
  const lineState = (line: DraftLine) => {
    const savedLine = saved?.lines.find((row) => row.id === line.lineId);
    const unavailable =
      savedLine?.unavailable ??
      !items.some(
        (row) =>
          row.id === line.item_id &&
          (row.kind === 'coffee') === !!line.coffee_choice,
      );
    return {
      unavailable,
      max: unavailable && savedLine ? savedLine.quantity : maxQuantity,
    };
  };
  const validDraft =
    draft.length > 0 &&
    draft.every((line) => {
      const { unavailable, max } = lineState(line);
      return (
        line.quantity >= 1 &&
        line.quantity <= max &&
        (!unavailable || !!line.lineId)
      );
    });

  async function save(action: () => Promise<RequestSummary | null>) {
    mutation.current.version += 1;
    mutation.current.pending = true;
    setPending(true);
    setError('');
    try {
      setSaved(await action());
      clearDraft();
      setConfirming(undefined);
      onSaved?.(
        confirming
          ? 'Request withdrawn.'
          : editing
            ? 'Request updated.'
            : 'Request submitted.',
      );
    } catch (problem) {
      const message =
        problem instanceof Error
          ? problem.message
          : 'Could not save your request. Try again.';
      setError(message);
      if (problem instanceof ApiError && problem.status === 409) {
        if (message === 'Requests are closed for this run.') setBlocked(true);
        onConflict?.(message);
      }
      try {
        const [latest, currentMenus] = await Promise.all([
          actions.load(),
          actions.menus(),
        ]);
        setSaved(latest);
        setMenus(currentMenus);
      } catch {
        /* Keep the last loaded request while reconnecting. */
      }
      setConfirming(undefined);
    } finally {
      mutation.current.pending = false;
      setPending(false);
    }
  }

  return (
    <Postcard>
      <section className="stack" aria-label="Your request">
        <h3>
          {showingDraft && (closed || stale)
            ? 'Unsaved request draft'
            : isEditing
              ? 'Edit request'
              : saved
                ? 'Submitted request'
                : 'Your request draft'}
        </h3>
        {(error || requestError || stale) && (
          <p role="alert" className="alert">
            {error ||
              requestError ||
              'Your submitted request changed. Review the latest request.'}
          </p>
        )}
        {closed && <p>Requests are closed for this run.</p>}
        {showingDraft && (closed || stale) && (
          <p role="status">
            Your unsaved draft is preserved below. It cannot be submitted while
            this run is closed or the saved request has changed.{' '}
            <ScreenLink href={`/runs/${runId}`}>
              View authoritative run state
            </ScreenLink>
          </p>
        )}
        {mode === 'summary' && saved === null && !closed && (
          <ScreenLink className={linkClass} href={`/runs/${runId}/request`}>
            Choose items
          </ScreenLink>
        )}
        {showingDraft && (closed || stale) && saved && (
          <section aria-label="Latest saved request">
            <h4>Latest saved request</h4>
            {saved.lines.map((line) => (
              <p key={line.id}>
                {line.quantity} × {line.name}
                {line.note && <span> · {line.note}</span>}
              </p>
            ))}
          </section>
        )}
        {mode !== 'summary' && fields && !adding && (
          <section aria-label="Unadded item draft">
            <h4>Unadded item draft</h4>
            <p>
              {quantity} × {item?.name ?? 'Selected item'}
              {item?.kind === 'coffee' && ` · ${choice}`}
            </p>
            {note && <p>{note}</p>}
          </section>
        )}
        {saved === undefined && !requestError && (
          <p role="status">Loading your request…</p>
        )}
        {lines.map((line, index) => {
          const { unavailable, max } = lineState(line);
          const unavailableQuantity = line.unavailable_quantity ?? 0;
          return (
            <div key={line.key} className={isEditing ? 'stack' : undefined}>
              <p>
                {line.quantity} × {line.name}
                {line.coffee_choice ? ` · ${line.coffee_choice}` : ''} ·{' '}
                {line.unit_price} RSD
                {isEditing && line.lineId && ' · Saved price'}
              </p>
              {unavailableQuantity > 0 && (
                <p role="status">
                  {unavailableQuantity} unavailable of {line.quantity} requested
                </p>
              )}
              {unavailable && (
                <p>
                  {line.lineId
                    ? isEditing
                      ? 'Unavailable. You can reduce or remove this line.'
                      : 'Unavailable'
                    : 'Unavailable. Remove this line to continue.'}
                </p>
              )}
              {isEditing ? (
                <>
                  <TextField
                    label={`Quantity for line ${index + 1}`}
                    type="number"
                    min={1}
                    max={max}
                    step={1}
                    value={line.quantity || ''}
                    disabled={pending}
                    error={
                      line.quantity < 1 || line.quantity > max
                        ? `Enter a whole number from 1 to ${max}.`
                        : undefined
                    }
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      setDraft((rows) =>
                        rows.map((row) =>
                          row.key === line.key
                            ? {
                                ...row,
                                quantity:
                                  Number.isInteger(value) && value > 0
                                    ? value
                                    : 0,
                              }
                            : row,
                        ),
                      );
                    }}
                  />
                  <TextField
                    label={`Note for line ${index + 1}`}
                    maxLength={500}
                    value={line.note}
                    disabled={pending}
                    onChange={(event) =>
                      setDraft((rows) =>
                        rows.map((row) =>
                          row.key === line.key
                            ? { ...row, note: event.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                </>
              ) : (
                line.note && <p>{line.note}</p>
              )}
              {adding && (
                <Button
                  variant="secondary"
                  disabled={closed || pending}
                  onClick={() =>
                    setDraft((rows) =>
                      rows.filter((row) => row.key !== line.key),
                    )
                  }
                >
                  Remove line {index + 1}
                </Button>
              )}
            </div>
          );
        })}
        <p>
          Estimated total:{' '}
          {saved && !showingDraft && !isEditing
            ? saved.estimated_total
            : draftTotal(lines)}{' '}
          RSD
        </p>
        {saved &&
          !closed &&
          !isEditing &&
          (confirming && !stale ? (
            <div className="stack">
              <p>Withdraw your submitted request from this run?</p>
              <Button
                disabled={pending}
                onClick={() =>
                  void save(async () => {
                    await actions.withdraw(confirming);
                    return null;
                  })
                }
              >
                {pending ? 'Withdrawing…' : 'Confirm withdrawal'}
              </Button>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => setConfirming(undefined)}
              >
                Keep request
              </Button>
            </div>
          ) : (
            <div className="run-actions">
              <ScreenLink
                className={linkClass}
                href={`/runs/${runId}/request/edit`}
              >
                Edit request
              </ScreenLink>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => {
                  setError('');
                  setConfirming(saved);
                }}
              >
                Withdraw request
              </Button>
            </div>
          ))}
        {stale && !saved && editing && (
          <Button
            variant="secondary"
            onClick={() => {
              setDraft([]);
              setEditing(undefined);
              setError('');
            }}
          >
            Start a new request
          </Button>
        )}
        {adding && (
          <>
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                if (
                  !item ||
                  !price ||
                  closed ||
                  pending ||
                  draft.length >= maxLines
                )
                  return;
                const key = crypto.randomUUID();
                setDraft((rows) => [
                  ...rows,
                  {
                    key,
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
              <fieldset className="stack" disabled={closed || pending}>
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
                {itemId && !item && (
                  <p role="status">
                    The selected item is no longer available. Choose another
                    item to add a line.
                  </p>
                )}
                {price && <p>Displayed price: {price} RSD</p>}
                <TextField
                  label="Quantity"
                  type="number"
                  required
                  min="1"
                  max={maxQuantity}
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
                <Button
                  type="submit"
                  disabled={!item || draft.length >= maxLines}
                >
                  Add line
                </Button>
              </fieldset>
            </form>
            {!isEditing && (
              <p>
                Drafts are not submitted. Prices are confirmed by the server
                when you submit.
              </p>
            )}
            {isEditing && !draft.length && (
              <p>
                Add a line to save, or cancel editing to withdraw your request.
              </p>
            )}
            <Button
              disabled={closed || pending || !validDraft}
              onClick={() =>
                void save(() =>
                  isEditing
                    ? actions.edit(
                        editing,
                        draft.map((line) =>
                          line.lineId
                            ? {
                                line_id: line.lineId,
                                quantity: line.quantity,
                                note: line.note,
                              }
                            : requestInput(line),
                        ),
                      )
                    : actions.submit(draft.map(requestInput)),
                )
              }
            >
              {isEditing
                ? pending
                  ? 'Saving…'
                  : 'Save changes'
                : pending
                  ? 'Submitting…'
                  : 'Submit request'}
            </Button>
            {isEditing && (
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => {
                  clearDraft();
                  setError('');
                  onDiscard?.();
                }}
              >
                Cancel editing
              </Button>
            )}
          </>
        )}
        {mode !== 'summary' && (showingDraft || fields) && (
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => {
              clearDraft();
              setError('');
              onDiscard?.();
            }}
          >
            Discard draft
          </Button>
        )}
      </section>
    </Postcard>
  );
}
