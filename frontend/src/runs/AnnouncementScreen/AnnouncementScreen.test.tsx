import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { AnnouncementScreen } from '@/runs/AnnouncementScreen/AnnouncementScreen';
import { ApiError, type OfficeRun } from '@/shared/api/api';
import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';

const run = { id: 'run-1' } as OfficeRun;
test('announces the chosen duration and returns to Office runs', async () => {
  const announce = vi.fn(async () => run);
  window.history.replaceState({}, '', '/runs/announce');
  render(<AnnouncementScreen load={async () => null} announce={announce} />);
  await userEvent.click(await screen.findByRole('button', { name: '30 min' }));
  await userEvent.click(
    screen.getByRole('button', { name: 'Announce a 30-minute run' }),
  );
  await waitFor(() => expect(window.location.pathname).toBe('/runs'));
  expect(announce).toHaveBeenCalledWith(30);
});
test('retains eligible choices across navigation and clears explicit discard', async () => {
  function Visit({ show }: { show: boolean }) {
    return (
      <VisitDrafts>
        {show && (
          <AnnouncementScreen
            load={async () => null}
            announce={async () => run}
          />
        )}
      </VisitDrafts>
    );
  }
  const view = render(<Visit show />);
  await userEvent.type(
    await screen.findByLabelText('Custom minutes (1–180)'),
    '23',
  );
  view.rerender(<Visit show={false} />);
  view.rerender(<Visit show />);
  expect(await screen.findByLabelText('Custom minutes (1–180)')).toHaveValue(
    23,
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Discard choices' }),
  );
  expect(screen.getByLabelText('Custom minutes (1–180)')).toHaveValue(null);
});

test('validates custom minutes and keeps choices after a competing announcement', async () => {
  const announce = vi.fn(async () => {
    throw new ApiError(
      409,
      'A colleague already announced the active run. The latest run is shown below.',
      'run_already_active',
    );
  });
  const load = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(null)
    .mockResolvedValue({ ...run, title: 'Competing run' });
  render(<AnnouncementScreen load={load} announce={announce} />);
  const field = await screen.findByLabelText('Custom minutes (1–180)');
  await userEvent.type(field, '181');
  expect(screen.getByRole('button', { name: /Announce a 15/ })).toBeDisabled();
  await userEvent.clear(field);
  await userEvent.type(field, '23');
  await userEvent.click(
    screen.getByRole('button', { name: 'Announce a 23-minute run' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'A colleague already announced the active run.',
  );
  expect(
    await screen.findByRole('link', { name: 'View the active run' }),
  ).toHaveAttribute('href', '/runs');
  expect(field).toHaveValue(23);
  expect(announce).toHaveBeenCalledTimes(1);
});
test('reconciles an announcement screen when a run ends elsewhere', async () => {
  let active: OfficeRun | null = { ...run, title: 'Existing run' };
  render(
    <AnnouncementScreen load={async () => active} announce={async () => run} />,
  );
  expect(
    await screen.findByRole('link', { name: 'View the active run' }),
  ).toBeVisible();
  active = null;
  fireEvent.focus(window);
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Announce a 15-minute run' }),
    ).toBeEnabled(),
  );
});
