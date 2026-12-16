import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ShoppingRedirect } from '@/runs/ShoppingRedirect/ShoppingRedirect';
import type { RunDetail } from '@/shared/api/api';

const detail = (status: string) =>
  ({ run: { id: 'run-1', status } }) as unknown as RunDetail;

afterEach(() => window.history.replaceState({}, '', '/'));

it.each([
  ['shopping', '/runs'],
  ['accepting', '/runs'],
  ['collected', '/runs/run-1'],
  ['cancelled', '/runs/run-1'],
])('redirects a %s run to %s', async (status, path) => {
  window.history.replaceState({}, '', '/runs/run-1/shopping');
  render(
    <ShoppingRedirect
      id="run-1"
      load={vi.fn().mockResolvedValue(detail(status))}
    />,
  );
  expect(screen.getByRole('status')).toBeVisible();
  await waitFor(() => expect(window.location.pathname).toBe(path));
});

it('falls back to Office runs when the run cannot be loaded', async () => {
  window.history.replaceState({}, '', '/runs/run-1/shopping');
  render(
    <ShoppingRedirect
      id="run-1"
      load={vi.fn().mockRejectedValue(new Error())}
    />,
  );
  await waitFor(() => expect(window.location.pathname).toBe('/runs'));
});
