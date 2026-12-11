import { useEffect, useId, useState, type FormEvent } from 'react';
import { useVisitDraft } from '@/shared/drafts/drafts';
import type { MenuItem, ShopMenu, ItemValues } from '@/shared/api/api';
import { Button } from '@/design-system/Button/Button';
import { Postcard } from '@/design-system/Postcard/Postcard';
import { TextField } from '@/design-system/TextField/TextField';

export function MenuItemCard({
  item,
  children,
}: {
  item: MenuItem;
  children?: React.ReactNode;
}) {
  const [choice, setChoice] = useState<'blend' | 'specialty'>('specialty');
  const id = useId();
  const selectable = item.available && !item.retired;
  return (
    <Postcard tone={selectable ? 'green' : 'lavender'} aria-labelledby={id}>
      <div className="stack">
        <h3 id={id}>{item.name}</h3>
        <p>
          {item.retired
            ? 'Retired'
            : item.available
              ? 'Available'
              : 'Currently unavailable'}
        </p>
        {item.kind === 'coffee' && (
          <fieldset className="coffee-choice" disabled={!selectable}>
            <legend>Coffee choice</legend>
            {(['blend', 'specialty'] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name={id}
                  value={value}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                />
                {value === 'blend' ? 'Blend' : 'Specialty'}
              </label>
            ))}
          </fieldset>
        )}
        <p className="menu-price">
          {item.kind === 'coffee' ? item[`${choice}_price`] : item.price} RSD
        </p>
        {children}
      </div>
    </Postcard>
  );
}

export function MenuItemForm({
  item,
  coffeeShop,
  pending,
  draft,
  onDraftChange,
  readOnly = false,
  onSave,
  onCancel,
}: {
  item?: MenuItem;
  coffeeShop: boolean;
  pending: boolean;
  draft?: ItemValues;
  onDraftChange?: (values: ItemValues) => void;
  readOnly?: boolean;
  onSave: (values: ItemValues) => Promise<void>;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState(draft?.kind || item?.kind || 'other');
  function values(form: HTMLFormElement): ItemValues {
    const data = new FormData(form);
    const kind = data.get('kind') === 'coffee' ? 'coffee' : 'other';
    return {
      name: String(data.get('name') ?? ''),
      kind,
      price: kind === 'other' ? String(data.get('price')) : null,
      blend_price: kind === 'coffee' ? String(data.get('blend_price')) : null,
      specialty_price:
        kind === 'coffee' ? String(data.get('specialty_price')) : null,
      available: data.has('available'),
      retired: data.has('retired'),
    };
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!readOnly) {
      const current = values(event.currentTarget);
      await onSave({ ...current, name: current.name.trim() });
    }
  }
  return (
    <form
      className="stack menu-editor"
      onSubmit={submit}
      onChange={(event) => onDraftChange?.(values(event.currentTarget))}
      aria-label={item ? `Edit ${item.name}` : 'New menu item'}
      aria-busy={pending}
    >
      <fieldset className="stack" disabled={pending || readOnly}>
        <legend>{item ? 'Edit menu item' : 'New menu item'}</legend>
        <TextField
          autoFocus
          label="Item name"
          name="name"
          required
          maxLength={100}
          pattern=".*\S.*"
          defaultValue={draft?.name ?? item?.name}
        />
        {coffeeShop && (
          <label>
            Item kind{' '}
            <select
              name="kind"
              value={kind}
              onChange={(event) =>
                setKind(event.target.value as 'coffee' | 'other')
              }
            >
              <option value="other">Non-coffee</option>
              <option value="coffee">Coffee</option>
            </select>
          </label>
        )}
        {(kind === 'coffee'
          ? ['blend_price', 'specialty_price']
          : ['price']
        ).map((key) => (
          <TextField
            key={key}
            label={
              key === 'price'
                ? 'Price (RSD)'
                : key === 'blend_price'
                  ? 'Blend price (RSD)'
                  : 'Specialty price (RSD)'
            }
            name={key}
            type="number"
            min="0"
            max="99999999.99"
            step="0.01"
            required
            defaultValue={
              draft?.[key as 'price' | 'blend_price' | 'specialty_price'] ??
              item?.[key as 'price' | 'blend_price' | 'specialty_price'] ??
              ''
            }
          />
        ))}
        <label>
          <input
            type="checkbox"
            name="available"
            defaultChecked={draft?.available ?? item?.available ?? true}
          />{' '}
          Available
        </label>
        <label>
          <input
            type="checkbox"
            name="retired"
            defaultChecked={draft?.retired ?? item?.retired ?? false}
          />{' '}
          Retired
        </label>
      </fieldset>
      <div className="menu-actions">
        {!readOnly && (
          <Button type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save item'}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function Menus({
  load,
  save,
  reorder,
}: {
  load: () => Promise<ShopMenu[]>;
  save?: (
    shop: string,
    id: string | undefined,
    values: ItemValues,
  ) => Promise<MenuItem>;
  reorder?: (shop: string, ids: string[]) => Promise<void>;
}) {
  const [menus, setMenus] = useState<ShopMenu[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useVisitDraft<{
    shop: string;
    item?: MenuItem;
    values?: ItemValues;
  }>('menu-editor');
  useEffect(() => {
    if (pending || (editing && !loading)) return;
    let live = true;
    let refreshing = false;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
        const rows = await load();
        if (live) {
          setMenus(rows);
          setError((previous) =>
            previous === 'Could not load menus. Try refreshing menus.'
              ? ''
              : previous,
          );
        }
      } catch {
        if (live) setError('Could not load menus. Try refreshing menus.');
      } finally {
        refreshing = false;
        if (live) setLoading(false);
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
  }, [load, pending, editing, loading]);
  async function perform(action: () => Promise<void>) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not save menu. Try again.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="stack menus" aria-labelledby="menus-title">
      <div className="menu-heading">
        <div>
          <p className="eyebrow">Two stops, plenty of choice</p>
          <h2 id="menus-title">Shop menus</h2>
        </div>
        <Button
          variant="secondary"
          disabled={pending || loading}
          onClick={() =>
            void perform(async () => {
              setMenus(await load());
              setNotice('Menus refreshed.');
            })
          }
        >
          Refresh menus
        </Button>
      </div>
      {editing && !save && (
        <p role="status" className="alert">
          Your menu-maintainer permission changed. Your unfinished menu edit is
          available to read or discard, but cannot be saved.
        </p>
      )}
      {loading && <p role="status">Loading menus…</p>}
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {menus.map((shop) => (
        <section key={shop.id} className="stack" aria-label={shop.name}>
          <div className="menu-heading">
            <h3>{shop.name}</h3>
            {save && (
              <Button
                disabled={pending || !!editing}
                onClick={() => setEditing({ shop: shop.id })}
              >
                Add item to {shop.name}
              </Button>
            )}
          </div>
          {!shop.items.some((item) => !item.retired) && (
            <p>No current items. The menu maintainer will add choices here.</p>
          )}
          <div className="menu-grid">
            {shop.items
              .filter((item) => save || !item.retired)
              .map((item, index) => (
                <MenuItemCard key={item.id} item={item}>
                  {save && (
                    <div className="menu-actions">
                      <Button
                        variant="secondary"
                        disabled={pending || !!editing}
                        onClick={() => setEditing({ shop: shop.id, item })}
                      >
                        Edit {item.name}
                      </Button>
                      {reorder && (
                        <>
                          <Button
                            variant="secondary"
                            disabled={pending || !!editing || index === 0}
                            onClick={() => move(shop, index, -1)}
                          >
                            Move {item.name} up
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={
                              pending ||
                              !!editing ||
                              index === shop.items.length - 1
                            }
                            onClick={() => move(shop, index, 1)}
                          >
                            Move {item.name} down
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </MenuItemCard>
              ))}
          </div>
          {editing?.shop === shop.id && (
            <MenuItemForm
              key={editing.item?.id || shop.id}
              item={editing.item}
              draft={editing.values}
              readOnly={!save}
              onDraftChange={(values) => setEditing({ ...editing, values })}
              coffeeShop={shop.id === 'coffee'}
              pending={pending}
              onCancel={() => setEditing(undefined)}
              onSave={(values) =>
                perform(async () => {
                  if (!save) return;
                  const saved = await save(shop.id, editing.item?.id, values);
                  setMenus((rows) =>
                    rows.map((row) =>
                      row.id !== shop.id
                        ? row
                        : {
                            ...row,
                            items: editing.item
                              ? row.items.map((item) =>
                                  item.id === saved.id ? saved : item,
                                )
                              : [...row.items, saved],
                          },
                    ),
                  );
                  setEditing(undefined);
                  setNotice('Menu item saved.');
                })
              }
            />
          )}
        </section>
      ))}
    </section>
  );

  function move(shop: ShopMenu, index: number, direction: number) {
    void perform(async () => {
      const reordered = [...shop.items];
      [reordered[index], reordered[index + direction]] = [
        reordered[index + direction],
        reordered[index],
      ];
      await reorder!(
        shop.id,
        reordered.map((item) => item.id),
      );
      setMenus((rows) =>
        rows.map((row) =>
          row.id === shop.id ? { ...row, items: reordered } : row,
        ),
      );
      setNotice('Menu order saved.');
    });
  }
}
