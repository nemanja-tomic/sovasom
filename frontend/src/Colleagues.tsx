import { useEffect, useState, type FormEvent } from 'react';
import type { Account, Colleague, Handoff, Permissions } from './api';
import { MembershipAction } from './MembershipAction';
import { Button } from './design-system/Button';
import { Postcard } from './design-system/Postcard';
import { TextField } from './design-system/TextField';

export function Colleagues({
  load,
  create,
  save,
  reset,
  ownId,
  changeMembership,
  deleteAccount,
}: {
  reset?: (id: string, email?: string) => Promise<Handoff>;
  ownId?: string;
  deleteAccount?: (id: string) => Promise<void>;
  changeMembership?: (
    id: string,
    action: 'remove' | 'restore',
  ) => Promise<Colleague>;
  load: () => Promise<Colleague[]>;
  create: (
    values: Permissions & { email: string; display_name: string },
  ) => Promise<Handoff>;
  save: (id: string, values: Partial<Permissions>) => Promise<Account>;
}) {
  const [people, setPeople] = useState<Colleague[]>([]);
  const [handoff, setHandoff] = useState<Handoff>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let live = true;
    load()
      .then((rows) => {
        if (live) setPeople(rows);
      })
      .catch((error: unknown) => {
        if (live)
          setError(
            error instanceof Error
              ? error.message
              : 'Could not load colleagues.',
          );
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [load]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError('');
    setNotice('');
    try {
      const result = await create({
        email: String(data.get('email')),
        display_name: String(data.get('display_name')),
        is_administrator: data.has('administrator'),
        is_menu_maintainer: data.has('maintainer'),
      });
      setHandoff(result);
      setPeople((rows) => [...rows, result.colleague]);
      form.reset();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not add colleague.',
      );
    } finally {
      setPending(false);
    }
  }
  async function update(person: Account, values: Partial<Permissions>) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      const saved = await save(person.id, values);
      setPeople((rows) =>
        rows.map((row) => (row.id === saved.id ? saved : row)),
      );
      setNotice('Permissions saved.');
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not save permissions.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="stack" aria-labelledby="colleagues-title">
      <h2 id="colleagues-title">Colleagues and permissions</h2>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {handoff ? (
        <Postcard tone="green">
          <div className="stack">
            <h2>Private credential handoff</h2>
            <p>
              Confirm {handoff.colleague.display_name}’s identity outside the
              app before privately sharing this temporary password. It is shown
              once and cannot be retrieved.
            </p>
            <p className="credential">{handoff.temporary_password}</p>
            <p>
              Expires: {new Date(handoff.expires_at).toLocaleString()}. A
              personal password is required before office access.
            </p>
            <Button onClick={() => setHandoff(undefined)}>
              I’ve saved it privately
            </Button>
          </div>
        </Postcard>
      ) : (
        <Postcard>
          <form className="stack" onSubmit={submit} aria-busy={pending}>
            <h2>Add a colleague</h2>
            <TextField
              label="Display name"
              name="display_name"
              required
              maxLength={100}
              pattern=".*\S.*"
              disabled={pending || !!handoff}
            />
            <TextField
              label="Login email"
              name="email"
              type="email"
              required
              maxLength={320}
              disabled={pending || !!handoff}
            />
            <label>
              <input
                type="checkbox"
                name="administrator"
                disabled={pending || !!handoff}
              />{' '}
              Office administrator
            </label>
            <p>
              Administrators have equal authority to manage colleagues and
              permissions.
            </p>
            <label>
              <input
                type="checkbox"
                name="maintainer"
                disabled={pending || !!handoff}
              />{' '}
              Menu maintainer
            </label>
            <Button type="submit" disabled={pending || !!handoff}>
              {pending ? 'Saving…' : 'Add colleague'}
            </Button>
          </form>
        </Postcard>
      )}
      {loading && <p role="status">Loading colleagues…</p>}
      {people.map((person) => {
        const membershipAction =
          person.membership_active === false ? 'restore' : 'remove';
        return (
          <Postcard key={person.id} tone="lavender">
            <div className="stack colleague-details">
              <h3>{person.display_name}</h3>
              <p>{person.email}</p>
              {membershipAction === 'restore' ? (
                <p>Office access ended</p>
              ) : (
                <>
                  {reset && (
                    <form
                      className="stack"
                      onSubmit={async (event) => {
                        event.preventDefault();
                        const email = String(
                          new FormData(event.currentTarget).get('email'),
                        );
                        setPending(true);
                        setError('');

                        try {
                          const result = await reset(person.id, email);
                          setHandoff(result);
                          setPeople((rows) =>
                            rows.map((row) =>
                              row.id === result.colleague.id
                                ? result.colleague
                                : row,
                            ),
                          );
                        } catch (error) {
                          setError(
                            error instanceof Error
                              ? error.message
                              : 'Could not reset credentials.',
                          );
                        } finally {
                          setPending(false);
                        }
                      }}
                    >
                      <TextField
                        label={`Login email for ${person.display_name}`}
                        name="email"
                        type="email"
                        defaultValue={person.email}
                        required
                        maxLength={320}
                        disabled={pending || !!handoff}
                      />
                      <p>
                        Reset ends every session and issues a once-shown 24-hour
                        temporary password. Confirm identity outside the app
                        before handoff.
                      </p>
                      <Button type="submit" disabled={pending || !!handoff}>
                        Reset credentials for {person.display_name}
                      </Button>
                    </form>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      checked={person.is_administrator}
                      disabled={pending || !!handoff}
                      onChange={(event) =>
                        void update(person, {
                          is_administrator: event.target.checked,
                        })
                      }
                    />{' '}
                    Office administrator for {person.display_name}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={person.is_menu_maintainer}
                      disabled={pending || !!handoff}
                      onChange={(event) =>
                        void update(person, {
                          is_menu_maintainer: event.target.checked,
                        })
                      }
                    />{' '}
                    Menu maintainer for {person.display_name}
                  </label>
                </>
              )}
              {changeMembership && person.id !== ownId && (
                <MembershipAction
                  key={membershipAction}
                  kind={membershipAction}
                  name={person.display_name}
                  disabled={pending || !!handoff}
                  onConfirm={async () => {
                    setPending(true);
                    setNotice('');
                    try {
                      const saved = await changeMembership(
                        person.id,
                        membershipAction,
                      );
                      setPeople((rows) =>
                        rows.map((row) => (row.id === saved.id ? saved : row)),
                      );
                      setNotice(
                        membershipAction === 'restore'
                          ? 'Office access restored.'
                          : 'Office access removed.',
                      );
                    } finally {
                      setPending(false);
                    }
                  }}
                />
              )}
              {deleteAccount && (
                <MembershipAction
                  kind="delete"
                  name={person.display_name}
                  disabled={pending || !!handoff}
                  onConfirm={async () => {
                    setPending(true);
                    setNotice('');
                    try {
                      await deleteAccount(person.id);
                      setPeople((rows) =>
                        rows.filter((row) => row.id !== person.id),
                      );
                      setNotice('Account permanently deleted.');
                    } finally {
                      setPending(false);
                    }
                  }}
                />
              )}
            </div>
          </Postcard>
        );
      })}
    </section>
  );
}
