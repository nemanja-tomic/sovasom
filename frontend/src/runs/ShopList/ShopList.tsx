import { useId } from 'react';
import type { ShoppingGroup } from '@/shared/api/api';
import { describeLine } from '@/runs/ShopList/describeLine';

const shops = [
  { id: 'coffee', name: 'Coffee shop' },
  { id: 'bakery', name: 'Bakery' },
];

export function ShopList({
  lines,
  notice,
}: {
  lines: ShoppingGroup[];
  notice?: string;
}) {
  const titleId = useId();
  return (
    <section className="shopping-list stack" aria-labelledby={titleId}>
      <h4 id={titleId}>Shopping list</h4>
      {notice && <p className="run-line-note">{notice}</p>}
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
                      {line.note && (
                        <span className="run-line-note">{line.note}</span>
                      )}
                    </summary>
                    <ul>
                      {line.contributions.map((contribution) => (
                        <li key={contribution.request_id}>
                          {contribution.quantity} × {contribution.name}
                          {Object.entries(contribution.submitted_names)
                            .filter(([name]) => name !== line.name)
                            .map(([name, quantity]) => (
                              <span className="run-line-note" key={name}>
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
          </div>
        );
      })}
    </section>
  );
}
