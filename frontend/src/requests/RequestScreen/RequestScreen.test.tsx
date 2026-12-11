import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { RequestScreen } from '@/requests/RequestScreen/RequestScreen';
import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import { ApiError, type OfficeRun } from '@/shared/api/api';
import type { RunActions } from '@/runs/RunsPanel/RunsPanel';

const run: OfficeRun = {
  id: 'original',
  runner_id: 'runner',
  runner_name: 'Runner',
  title: 'Original run',
  status: 'accepting',
  created_at: '2026-01-01T10:00:00Z',
  closes_at: '2099-01-01T10:15:00Z',
  duration_minutes: 15,
  revision: 1,
  ended_at: null,
  cancelled_reason: null,
};
const saved = {
  id: 'request',
  revision: 1,
  estimated_total: '120.00',
  lines: [
    {
      id: 'line',
      item_id: 'coffee',
      shop: 'coffee',
      name: 'Original coffee',
      quantity: 1,
      unit_price: '120.00',
      coffee_choice: 'blend' as const,
      note: '',
      unavailable: false,
      unavailable_quantity: 0,
    },
  ],
};
function fixture() {
  const detail = vi
    .fn()
    .mockResolvedValue({ run, requests: null, shopping: null });
  const load = vi.fn().mockResolvedValue({ ...run, id: 'new-active' });
  const edit = vi.fn().mockResolvedValue(saved);
  const actions: RunActions = {
    load,
    detail,
    history: vi.fn(),
    announce: vi.fn(),
    close: vi.fn(),
    changeDeadline: vi.fn(),
    cancel: vi.fn(),
    collect: vi.fn(),
    setUnavailable: vi.fn(),
    requests: vi.fn(() => ({
      menus: async () => [],
      load: async () => saved,
      submit: vi.fn(),
      edit,
      withdraw: vi.fn(),
    })),
  };
  return { actions, detail, load, edit };
}

it('keeps the original run and visibly preserves edits after cancellation and a new active run', async () => {
  const { actions, detail, load, edit } = fixture();
  render(
    <VisitDrafts>
      <RequestScreen
        id="original"
        editing
        actions={actions}
        onSaved={vi.fn()}
      />
    </VisitDrafts>,
  );
  const user = userEvent.setup();
  await user.type(
    await screen.findByLabelText('Note for line 1'),
    'My blocked draft',
  );
  detail.mockResolvedValue({
    run: { ...run, status: 'cancelled', cancelled_reason: 'Plans changed' },
    requests: [],
    shopping: null,
  });
  fireEvent.focus(window);
  expect(await screen.findByText('Cancelled')).toBeVisible();
  expect(screen.getByText('My blocked draft')).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'View authoritative run state' }),
  ).toHaveAttribute('href', '/runs/original');
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  expect(edit).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
  expect(detail).toHaveBeenLastCalledWith('original');
});

it('stops protected request display when authoritative access is lost', async () => {
  const { actions, detail } = fixture();
  render(
    <RequestScreen id="original" editing actions={actions} onSaved={vi.fn()} />,
  );
  expect(await screen.findByLabelText('Note for line 1')).toBeVisible();
  detail.mockRejectedValue(new ApiError(403, 'Office access unavailable.'));
  fireEvent.focus(window);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Office access unavailable.',
  );
  expect(screen.queryByText(/Original coffee/)).toBeNull();
});

it('ignores a slower accepting response after a newer cancellation response', async () => {
  const { actions, detail } = fixture();
  render(
    <RequestScreen id="original" editing actions={actions} onSaved={vi.fn()} />,
  );
  await screen.findByLabelText('Note for line 1');
  let finish: (value: {
    run: OfficeRun;
    requests: null;
    shopping: null;
  }) => void = () => {};
  detail
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({
      run: { ...run, status: 'cancelled' },
      requests: [],
      shopping: null,
    });
  fireEvent.focus(window);
  fireEvent.focus(window);
  expect(await screen.findByText('Cancelled')).toBeVisible();
  await act(async () => {
    finish({ run, requests: null, shopping: null });
  });
  expect(screen.getByText('Cancelled')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
});

it('locks an open editor at its closing deadline without waiting for the next run poll', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2099-01-01T10:14:59Z'));
  try {
    const { actions, edit } = fixture();
    await act(async () => {
      render(
        <RequestScreen
          id="original"
          editing
          actions={actions}
          onSaved={vi.fn()}
        />,
      );
    });
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1001);
    });
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.getByText(/Your unsaved draft is preserved/)).toBeVisible();
    expect(edit).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
