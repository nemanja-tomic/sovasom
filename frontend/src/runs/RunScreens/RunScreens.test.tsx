import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RunHistory, RunDetails } from '@/runs/RunScreens/RunScreens';

it('denies history without making a history request', () => {
  const load = vi.fn();
  render(<RunHistory administrator={false} load={load} />);
  expect(screen.getByText(/Only office administrators/)).toBeInTheDocument();
  expect(load).not.toHaveBeenCalled();
});

it('explains absent personal outcomes for a known ended run', async () => {
  render(
    <RunDetails
      id="ended"
      administrator={false}
      load={vi.fn().mockResolvedValue({
        run: {
          id: 'ended',
          title: 'A past run',
          runner_name: 'Runner',
          status: 'collected',
        },
        shopping: null,
        requests: [],
      })}
    />,
  );
  expect(
    await screen.findByText('You did not submit a request for this run.'),
  ).toBeInTheDocument();
});

it('discards privileged details and ignores pending responses after role loss', async () => {
  const privileged = {
    run: {
      id: 'ended',
      title: 'A past run',
      runner_name: 'Runner',
      status: 'collected',
    },
    shopping: null,
    requests: [
      {
        id: 'other',
        name: 'Other colleague',
        lines: [
          {
            id: 'private',
            quantity: 1,
            name: 'Secret pastry',
            unit_price: '123.00',
            note: 'Private note',
            unavailable_quantity: 0,
          },
        ],
      },
    ],
  };
  let finish: (value: typeof privileged) => void = () => {};
  const load = vi
    .fn()
    .mockResolvedValueOnce(privileged)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({ ...privileged, requests: [] });
  const { rerender } = render(
    <RunDetails id="ended" administrator load={load} />,
  );
  expect(await screen.findByText(/Secret pastry/)).toBeInTheDocument();
  fireEvent.focus(window);
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  rerender(<RunDetails id="ended" administrator={false} load={load} />);
  expect(screen.queryByText(/Secret pastry/)).not.toBeInTheDocument();
  finish(privileged);
  await screen.findByText('You did not submit a request for this run.');
  expect(screen.queryByText(/Private note/)).not.toBeInTheDocument();
});

it('loads the next administrator history page and links each selected run directly', async () => {
  const cursor = {
    before_id: 'latest',
    before_ended_at: '2026-12-01T09:00:00Z',
  };
  const load = vi
    .fn()
    .mockResolvedValueOnce({
      runs: [{ id: 'latest', title: 'Latest run', status: 'collected' }],
      next_cursor: cursor,
    })
    .mockResolvedValueOnce({
      runs: [{ id: 'older', title: 'Older run', status: 'cancelled' }],
      next_cursor: null,
    });
  render(<RunHistory administrator load={load} />);
  expect(
    await screen.findByRole('link', { name: 'Latest run' }),
  ).toHaveAttribute('href', '/runs/latest');
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  expect(
    await screen.findByRole('link', { name: 'Older run' }),
  ).toHaveAttribute('href', '/runs/older');
  expect(load).toHaveBeenLastCalledWith(cursor);
  expect(
    screen.queryByRole('button', { name: 'Load more' }),
  ).not.toBeInTheDocument();
});
