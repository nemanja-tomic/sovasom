import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { SaveContext } from '@/shared/drafts/saves';
import type { RequestActions } from '@/requests/RequestPanel/RequestPanel';
import {
  ApiError,
  type RequestSummary,
  type RequestInput,
} from '@/shared/api/api';

import {
  adjustLine,
  maxLines,
  maxQuantity,
  requestInput,
} from '@/requests/requestLines';

type Selection = RequestInput & { name: string; unit_price: string };
export type Tap = {
  item_id: string;
  coffee_choice: Selection['coffee_choice'];
  name: string;
  unit_price: string;
  delta: 1 | -1;
};
function match(saved: RequestSummary | null, row: Selection) {
  return saved?.lines.find(
    (line) =>
      line.item_id === row.item_id && line.coffee_choice === row.coffee_choice,
  );
}
function unchanged(saved: RequestSummary | null, next: Selection[]) {
  return (
    next.length === (saved?.lines.length ?? 0) &&
    next.every((row) => match(saved, row)?.quantity === row.quantity)
  );
}
const keyOf = (row: Selection) => `${row.item_id}:${row.coffee_choice}`;
export type Difference = {
  key: string;
  item_id: string;
  coffee_choice: Selection['coffee_choice'];
  name: string;
  wanted: number;
  confirmed: number;
};
export type Failure = {
  differences: Difference[];
  conflict?: 'replaced' | 'withdrawn';
};
type Attempt = {
  intended: Selection[];
  base: RequestSummary | null;
  failure?: Failure;
};
const quantities = (rows: Selection[]) =>
  new Map(rows.map((row) => [keyOf(row), row]));
/** Only the keys this tab changed, so a concurrent edit elsewhere is not a difference. */
function touched(base: RequestSummary | null, intended: Selection[]) {
  const before = quantities(base?.lines ?? []);
  const after = quantities(intended);
  return [...new Set([...before.keys(), ...after.keys()])].filter(
    (key) =>
      (before.get(key)?.quantity ?? 0) !== (after.get(key)?.quantity ?? 0),
  );
}
function differences(
  { base, intended }: Attempt,
  confirmed: RequestSummary | null,
): Difference[] {
  const wanted = quantities(intended);
  const current = quantities(confirmed?.lines ?? []);
  const known = quantities(base?.lines ?? []);
  return touched(base, intended).flatMap((key) => {
    const row = wanted.get(key) ?? current.get(key) ?? known.get(key)!;
    const result = {
      key,
      item_id: row.item_id,
      coffee_choice: row.coffee_choice,
      name: row.name,
      wanted: wanted.get(key)?.quantity ?? 0,
      confirmed: current.get(key)?.quantity ?? 0,
    };
    return result.wanted === result.confirmed ? [] : [result];
  });
}
function applyTo(confirmed: RequestSummary | null, attempt: Attempt) {
  const rows = new Map(quantities(confirmed?.lines ?? []));
  const wanted = quantities(attempt.intended);
  for (const key of touched(attempt.base, attempt.intended)) {
    const row = wanted.get(key);
    if (row) rows.set(key, row);
    else rows.delete(key);
  }
  return [...rows.values()];
}
async function write(
  actions: RequestActions,
  saved: RequestSummary | null,
  next: Selection[],
) {
  if (!saved) return actions.submit(next.map(requestInput));
  if (!next.length) {
    await actions.withdraw(saved);
    return null;
  }
  return actions.edit(
    saved,
    next.map((row) => {
      const line = match(saved, row);
      return line
        ? { line_id: line.id, quantity: row.quantity, note: line.note }
        : requestInput(row);
    }),
  );
}

function createSave(actions: RequestActions) {
  let saved: RequestSummary | null | undefined;
  let pending: Selection[] | undefined;
  let writing = false;
  let timer: number | undefined;
  let deadline = Infinity;
  let due = 0;
  let base: RequestSummary | null = null;
  let recovering = false;
  let attempt: Attempt | undefined;
  let unconfirmed = false;
  let failed: Attempt | undefined;
  let closed = false;
  let checks = 0;
  let refreshRun: (() => void) | undefined;
  let undoTap: Tap | undefined;
  let snapshot = {
    ready: false,
    undoTap: null as Tap | null,
    lines: [] as Selection[],
    message: '',
    error: '',
    unconfirmed: false,
    failure: undefined as Failure | undefined,
    closed: false,
    checks: 0,
  };
  const listeners = new Set<() => void>();
  function publish(message: string, error = '') {
    const confirmed = saved ?? null;
    let failure: Failure | undefined;
    if (failed) {
      const rows = differences(failed, confirmed);
      const conflict =
        failed.base && !confirmed
          ? ('withdrawn' as const)
          : failed.base && confirmed && failed.base.id !== confirmed.id
            ? ('replaced' as const)
            : undefined;
      failure = rows.length ? { differences: rows, conflict } : undefined;
    }
    snapshot = {
      ready: saved !== undefined,
      undoTap: undoTap ?? null,
      lines: pending ?? saved?.lines ?? [],
      message,
      error,
      unconfirmed,
      failure,
      closed,
      checks,
    };
    listeners.forEach((listener) => listener());
  }
  async function check() {
    if (!attempt || saved === undefined) return;
    const current = attempt;
    recovering = true;
    unconfirmed = false;
    checks += 1;
    publish('Checking');
    refreshRun?.();
    let confirmed: RequestSummary | null;
    try {
      confirmed = await actions.load();
    } catch {
      unconfirmed = true;
      publish('Checking');
      return;
    }
    saved = confirmed;
    recovering = false;
    attempt = undefined;
    if (pending !== current.intended) {
      base = saved;
      publish('Saving');
      schedule();
      return;
    }
    pending = undefined;
    if (unchanged(saved, current.intended)) {
      failed = undefined;
      publish(saved ? 'Sent' : 'Request withdrawn');
      return;
    }
    failed = current;
    publish('');
  }
  function recover(intended: Selection[]) {
    undoTap = undefined;
    attempt = { intended, base };
    void check();
  }
  async function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (writing || recovering || !pending || saved === undefined) return;
    if (closed) {
      recover(pending);
      return;
    }
    const submitted = pending;
    writing = true;
    try {
      saved = await write(actions, saved, pending);
    } catch (problem) {
      if (problem instanceof ApiError && problem.code === 'requests_closed')
        closed = true;
      recover(submitted);
      return;
    } finally {
      writing = false;
    }
    if (pending === submitted || unchanged(saved, pending)) {
      pending = undefined;
      failed = undefined;
      publish(saved ? 'Sent' : 'Request withdrawn');
      return;
    }
    base = saved;
    pending = pending.map((row) => ({
      ...row,
      unit_price: match(saved ?? null, row)?.unit_price ?? row.unit_price,
    }));
    publish('Saving');
    if (timer === undefined) void flush();
  }
  function change(next: Selection[], tap?: Tap) {
    if (saved === undefined) return;
    undoTap = tap;
    clearTimeout(timer);
    if (!writing && !recovering && unchanged(saved, next)) {
      pending = undefined;
      publish('');
      return;
    }
    if (!pending) base = saved ?? null;
    pending = next;
    publish('Saving');
    due = Date.now() + 300;
    schedule();
  }
  function schedule() {
    clearTimeout(timer);
    const delay = Math.min(due, deadline - 5000) - Date.now();
    if (delay <= 0) void flush();
    else timer = window.setTimeout(() => void flush(), delay);
  }
  function undo(
    canIncrease: (itemId: string, choice: Tap['coffee_choice']) => boolean,
  ) {
    const tap = undoTap;
    undoTap = undefined;
    if (!tap || saved === undefined) return publish(snapshot.message);
    if (Date.now() >= deadline) return publish('', 'Requests closed.');
    const lines = pending ?? saved?.lines ?? [];
    const line = lines.find(
      (row) =>
        row.item_id === tap.item_id && row.coffee_choice === tap.coffee_choice,
    );
    if (tap.delta < 0) {
      if (!canIncrease(tap.item_id, tap.coffee_choice))
        return publish('', 'That item is no longer available.');
      if (line ? line.quantity >= maxQuantity : lines.length >= maxLines)
        return publish(snapshot.message);
      change(
        line
          ? adjustLine(lines, line, 1)
          : [...lines, { ...tap, quantity: 1, note: '' }],
      );
    } else if (line) {
      change(adjustLine(lines, line, -1));
    } else publish(snapshot.message);
  }
  return {
    undo,
    setDeadline(next: number) {
      deadline = next;
      if (next <= Date.now() && undoTap) {
        undoTap = undefined;
        publish(snapshot.message, snapshot.error);
      }
      if (timer !== undefined && pending) schedule();
    },
    change,
    flush,
    check,
    setRefreshRun(next?: () => void) {
      refreshRun = next;
    },
    retry() {
      if (!failed || writing || recovering || closed || saved === undefined)
        return;
      const merged = applyTo(saved, failed);
      failed = undefined;
      base = saved;
      pending = merged;
      publish('Saving');
      void flush();
    },
    dismiss() {
      failed = undefined;
      publish(snapshot.message, snapshot.error);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: () => snapshot,
    load() {
      if (pending) return;
      let live = true;
      saved = undefined;
      undoTap = undefined;
      publish(snapshot.message, snapshot.error);
      void actions
        .load()
        .then((request) => {
          if (live) {
            saved = request;
            publish(snapshot.message, snapshot.error);
          }
        })
        .catch(() => {
          if (live)
            publish('', 'Could not load your request. Refresh to retry.');
        });
      return () => {
        live = false;
      };
    },
  };
}
export function useRequestSave(
  actions: RequestActions,
  runId: string,
  deadline: number,
  refreshRun?: () => void,
) {
  const saves = useContext(SaveContext);
  const [save] = useState(
    () =>
      (saves?.get(runId) as ReturnType<typeof createSave> | undefined) ??
      createSave(actions),
  );
  useEffect(() => save.setDeadline(deadline), [save, deadline]);
  useEffect(() => {
    save.setRefreshRun(refreshRun);
    const recheck = () => void save.check();
    window.addEventListener('online', recheck);
    return () => window.removeEventListener('online', recheck);
  }, [save, refreshRun]);
  useEffect(() => {
    saves?.set(runId, save);
    const cancel = save.load();
    return () => {
      cancel?.();
      void save.flush();
    };
  }, [save, saves, runId]);
  return {
    ...useSyncExternalStore(save.subscribe, save.read),
    change: save.change,
    check: save.check,
    retry: save.retry,
    dismiss: save.dismiss,
    undo: save.undo,
  };
}
