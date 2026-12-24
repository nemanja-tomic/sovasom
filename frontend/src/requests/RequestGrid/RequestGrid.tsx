import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import type { RequestActions } from '@/requests/RequestPanel/RequestPanel';
import type { ShopMenu } from '@/shared/api/api';
import { Button } from '@/design-system/Button/Button';
import {
  adjustLine,
  maxLines,
  maxQuantity,
  draftTotal,
} from '@/requests/requestLines';
import {
  gridItems,
  firstScreen,
  type ShopFilter,
} from '@/requests/RequestGrid/gridItems';
import { Postcard } from '@/design-system/Postcard/Postcard';
import './RequestGrid.css';
import { useRequestSave } from '@/requests/RequestGrid/useRequestSave';
import type { RequestInput } from '@/shared/api/api';
type Choice = NonNullable<RequestInput['coffee_choice']>;
const labels = { specialty: 'Specialty', blend: 'Blend' };
export function RequestGrid({
  actions,
  locked,
  runId,
  deadline,
  refreshRun,
}: {
  refreshRun?: () => void;
  deadline: number;
  runId: string;
  actions: RequestActions;
  locked: boolean;
}) {
  const [menus, setMenus] = useState<ShopMenu[]>([]);
  const {
    ready,
    lines,
    message,
    change,
    undo,
    undoTap,
    error: saveError,
    unconfirmed,
    failure,
    closed,
    checks,
    check,
    retry,
    dismiss,
  } = useRequestSave(actions, runId, locked ? 0 : deadline, refreshRun);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<ShopFilter>('all');
  const [more, setMore] = useState(false);
  const focused = useRef<string | null>(null);
  useEffect(() => {
    let live = true;
    let latest = 0;
    function refresh() {
      const current = ++latest;
      actions
        .menus()
        .then((shops) => {
          if (live && current === latest) {
            setMenus(shops);
            setError('');
          }
        })
        .catch(() => {
          if (live && current === latest)
            setError('Could not load your request. Refresh to retry.');
        });
    }
    refresh();
    const stop = actions.watchMenus?.(refresh);
    return () => {
      live = false;
      stop?.();
    };
  }, [actions, checks]);
  // Moving a card in the DOM can drop focus; restore it to the same control.
  useLayoutEffect(() => {
    const key = focused.current;
    if (key && document.activeElement === document.body)
      document
        .querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)
        ?.focus();
  }, [menus]);
  if (!ready)
    return error || saveError ? (
      <p role="alert">{error || saveError}</p>
    ) : (
      <p role="status">Loading your request…</p>
    );
  const matches = gridItems(menus, filter);
  const items = more ? matches : matches.slice(0, firstScreen);
  const offered = new Set(gridItems(menus).map((item) => item.id));
  function reduce(row: (typeof lines)[number]) {
    change(adjustLine(lines, row, -1), {
      item_id: row.item_id,
      name: row.name,
      coffee_choice: row.coffee_choice,
      unit_price: row.unit_price,
      delta: -1,
    });
  }
  const stopped = locked || closed;
  const retryable =
    !!failure &&
    !stopped &&
    !failure.conflict &&
    failure.differences.every(
      (row) => row.wanted <= row.confirmed || offered.has(row.item_id),
    );
  const total = draftTotal(lines);
  const count = lines.reduce((sum, row) => sum + row.quantity, 0);
  return (
    <section aria-label="Your request" className="request-grid">
      <div className="request-catalogue">
        <div role="group" aria-label="Shop filter" className="request-filters">
          {(
            [
              ['all', 'All'],
              ['coffee', 'Coffee shop'],
              ['bakery', 'Bakery'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          className="request-products"
          onFocus={(event) => {
            focused.current =
              (event.target as HTMLElement).dataset.focusKey ?? null;
          }}
          onBlur={(event) => {
            if (event.relatedTarget) focused.current = null;
          }}
        >
          {!items.length && <p>No items available.</p>}
          {items.map((item) => {
            const choice =
              item.kind === 'coffee' ? (choices[item.id] ?? 'specialty') : null;
            const line = lines.find(
              (row) => row.item_id === item.id && row.coffee_choice === choice,
            );
            const quantity = line?.quantity ?? 0;
            const price =
              line?.unit_price ??
              (choice ? item[`${choice}_price`] : item.price);
            const name = choice ? `${item.name} ${labels[choice]}` : item.name;
            const disabled =
              stopped ||
              quantity >= maxQuantity ||
              (!line && lines.length >= maxLines);
            function adjust(delta: 1 | -1) {
              const tap = {
                item_id: item.id,
                name: item.name,
                coffee_choice: choice,
                unit_price: price ?? '',
                delta,
              };
              if (line) change(adjustLine(lines, line, delta), tap);
              else if (price)
                change(
                  [
                    ...lines,
                    {
                      item_id: item.id,
                      name: item.name,
                      coffee_choice: choice,
                      quantity: 1,
                      note: '',
                      unit_price: price,
                    },
                  ],
                  tap,
                );
            }
            return (
              <article
                key={item.id}
                aria-label={item.name}
                className="request-product"
              >
                <button
                  className="request-add"
                  data-focus-key={`${item.id}:tap`}
                  onClick={() => adjust(1)}
                  disabled={disabled}
                  aria-label={`Request ${name} for ${price} RSD`}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 104 72"
                    width="104"
                    height="72"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    fill="var(--peach)"
                  >
                    <ellipse
                      cx="52"
                      cy="61"
                      rx="40"
                      ry="5"
                      stroke="none"
                      fill="var(--lavender)"
                    />
                    {choice ? (
                      <>
                        <path d="M75 27C101 18 95 48 74 47" fill="none" />
                        <path
                          d="M23 24H78Q78 61 59 61H42Q23 61 23 24Z"
                          fill="var(--paper)"
                        />
                        <ellipse cx="50.5" cy="24" rx="27.5" ry="7" />
                        <path
                          d="M44 11Q38 7 44 3M56 11Q50 7 56 3M43 38Q45 45 51 45T59 38"
                          fill="none"
                        />
                      </>
                    ) : (
                      <>
                        <path d="M9 51Q13 21 39 24Q52 12 65 24Q91 21 95 51Q95 62 71 52Q52 61 33 52Q9 62 9 51Z" />
                        <path
                          d="M39 24Q32 31 33 52M65 24Q72 31 71 52M21 30Q17 40 27 54M83 30Q87 40 77 54"
                          fill="none"
                        />
                      </>
                    )}
                  </svg>
                  <b>{item.name}</b>
                  <span>{price} RSD</span>
                </button>
                {choice && (
                  <div role="group" aria-label={`${item.name} coffee choice`}>
                    {(['specialty', 'blend'] as const).map((option) => (
                      <button
                        key={option}
                        data-focus-key={`${item.id}:${option}`}
                        aria-label={`${item.name} ${labels[option]}`}
                        aria-pressed={choice === option}
                        onClick={() =>
                          setChoices((previous) => ({
                            ...previous,
                            [item.id]: option,
                          }))
                        }
                      >
                        {labels[option]}
                      </button>
                    ))}
                  </div>
                )}
                <div className="request-quantity">
                  <Button
                    variant="secondary"
                    onClick={() => adjust(-1)}
                    data-focus-key={`${item.id}:${choice}:remove`}
                    aria-label={`Remove ${name}`}
                    disabled={stopped || !quantity}
                  >
                    −
                  </Button>
                  <output aria-label={`${name} quantity`}>{quantity}</output>
                  <Button
                    data-focus-key={`${item.id}:${choice}:add`}
                    onClick={() => adjust(1)}
                    aria-label={`Add ${name}`}
                    disabled={disabled}
                  >
                    +
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
        {items.length < matches.length && (
          <Button variant="secondary" onClick={() => setMore(true)}>
            Load more
          </Button>
        )}
      </div>
      <Postcard tone="green" className="request-receipt">
        <Button
          className="request-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Close summary' : 'Your request'} · {count}{' '}
          {count === 1 ? 'item' : 'items'} · {total} RSD
        </Button>
        <div className="request-details" data-expanded={expanded}>
          <h3>Your request</h3>
          {!lines.length && <p>Tap an item to request it.</p>}
          {lines.map((row) => {
            const label = `${row.name}${row.coffee_choice ? ` ${labels[row.coffee_choice]}` : ''}`;
            return (
              <p
                key={`${row.item_id}-${row.coffee_choice}`}
                className="request-line"
              >
                <span>
                  {row.quantity} × {label} · {row.unit_price} RSD
                </span>
                {!offered.has(row.item_id) && (
                  <Button
                    variant="secondary"
                    disabled={stopped}
                    aria-label={`Remove ${label}`}
                    onClick={() => reduce(row)}
                  >
                    −
                  </Button>
                )}
              </p>
            );
          })}
          <strong>Estimated total: {total} RSD</strong>
        </div>
        <p role="status">{message}</p>
        {unconfirmed && (
          <p>
            Could not confirm your request yet. Your changes are kept and
            nothing is sent again until you check.{' '}
            <Button variant="secondary" onClick={() => void check()}>
              Check again
            </Button>
          </p>
        )}
        {failure && (
          <div role="alert" className="request-recovery">
            <p>
              {stopped
                ? 'Requests closed. The confirmed request is shown. These changes missed closing:'
                : failure.conflict === 'withdrawn'
                  ? 'Your request was withdrawn elsewhere. Tap an item to start again. Unsaved changes:'
                  : failure.conflict === 'replaced'
                    ? 'Your request was replaced elsewhere. Review it before changing it. Unsaved changes:'
                    : 'Some changes were not saved. The confirmed request is shown. Unsaved changes:'}
            </p>
            <ul>
              {failure.differences.map((row) => (
                <li key={row.key}>
                  {row.name} {row.coffee_choice && labels[row.coffee_choice]}:
                  you wanted {row.wanted}, confirmed {row.confirmed}
                </li>
              ))}
            </ul>
            {!stopped && (
              <>
                {retryable && <Button onClick={retry}>Retry</Button>}{' '}
                <Button variant="secondary" onClick={dismiss}>
                  Dismiss
                </Button>
              </>
            )}
          </div>
        )}
        {undoTap && !stopped && !failure && (
          <Button
            variant="secondary"
            onClick={() => undo((itemId) => offered.has(itemId))}
            aria-label={`Undo ${undoTap.delta > 0 ? 'adding' : 'removing'} ${undoTap.name}${undoTap.coffee_choice ? ` ${labels[undoTap.coffee_choice]}` : ''}`}
          >
            Undo
          </Button>
        )}
        {(error || saveError) && <p role="alert">{error || saveError}</p>}
      </Postcard>
    </section>
  );
}
