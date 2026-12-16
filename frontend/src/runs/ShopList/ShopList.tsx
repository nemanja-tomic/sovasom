import { useId } from 'react';
import type { ShoppingGroup } from '@/shared/api/api';
import { describeLine } from '@/runs/ShopList/describeLine';
import { Button } from '@/design-system/Button/Button';
import { TextField } from '@/design-system/TextField/TextField';

const shops = [
  { id: 'coffee', name: 'Coffee shop' },
  { id: 'bakery', name: 'Bakery' },
];

export type ShopListEditing = {
  drafts: Record<string, string>;
  pending?: string;
  onChange: (lineId: string, value: string) => void;
  onSave: (requestId: string, lineId: string, quantity: number) => void;
  onDiscard: () => void;
};

export function ShopList({
  lines,
  notice,
  editing,
}: {
  lines: ShoppingGroup[];
  notice?: string;
  editing?: ShopListEditing;
}) {
  const titleId = useId();
  return (
    <section className="shopping-list stack" aria-labelledby={titleId}>
      <h4 id={titleId}>Shopping list</h4>
      {notice && <p className="run-line-note">{notice}</p>}
      {editing && Object.keys(editing.drafts).length > 0 && (
        <Button
          variant="secondary"
          disabled={!!editing.pending}
          onClick={editing.onDiscard}
        >
          Discard unavailable quantity changes
        </Button>
      )}
      {lines.length === 0 && <p>No requests submitted yet.</p>}
      {shops.map((shop) => {
        const groups = lines.filter((line) => line.shop === shop.id);
        if (!groups.length) return null;
        return (
          <div key={shop.id} className="run-shop stack">
            <h5>{shop.name}</h5>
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
                      {editing && (
                        <span className="run-line-note">
                          {line.unavailable_quantity} unavailable ·{' '}
                          {line.collect_quantity} to collect
                        </span>
                      )}
                      {line.note && (
                        <span className="run-line-note">{line.note}</span>
                      )}
                    </summary>
                    <ul>
                      {line.contributions.map((contribution) => (
                        <li key={contribution.request_id}>
                          {contribution.quantity} × {contribution.name}
                          {editing && (
                            <span className="run-line-note">
                              {contribution.unavailable_quantity} unavailable ·{' '}
                              {contribution.collect_quantity} to collect
                            </span>
                          )}
                          {Object.entries(contribution.submitted_names)
                            .filter(([name]) => name !== line.name)
                            .map(([name, quantity]) => (
                              <span className="run-line-note" key={name}>
                                Submitted as {quantity} × {name}
                              </span>
                            ))}
                          {editing && (
                            <ul className="run-lines">
                              {contribution.lines.map((requestLine) => {
                                const quantity =
                                  editing.drafts[requestLine.id] ??
                                  String(requestLine.unavailable_quantity);
                                const valid =
                                  quantity !== '' &&
                                  Number.isInteger(Number(quantity)) &&
                                  Number(quantity) >= 0 &&
                                  Number(quantity) <= requestLine.quantity;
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
                                      disabled={!!editing.pending}
                                      onChange={(event) =>
                                        editing.onChange(
                                          requestLine.id,
                                          event.target.value,
                                        )
                                      }
                                      error={
                                        valid
                                          ? undefined
                                          : `Enter a whole number from 0 to ${requestLine.quantity}.`
                                      }
                                    />
                                    <Button
                                      variant="secondary"
                                      aria-label={`Save unavailable quantity for ${requestLine.name} requested by ${contribution.name}`}
                                      disabled={!!editing.pending || !valid}
                                      onClick={() =>
                                        editing.onSave(
                                          contribution.request_id,
                                          requestLine.id,
                                          Number(quantity),
                                        )
                                      }
                                    >
                                      {editing.pending === 'unavailable'
                                        ? 'Saving outcome…'
                                        : 'Save unavailable quantity'}
                                    </Button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
