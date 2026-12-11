import { act, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { PushNotice } from '@/app/PushNotice/PushNotice';

test('deduplicates notices and links to authenticated current-state navigation', () => {
  const worker = new EventTarget();
  vi.stubGlobal('navigator', { serviceWorker: worker });
  render(<PushNotice />);
  const send = (tag: string, title: string) =>
    act(() => {
      worker.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'office-push',
            tag,
            title,
            run_id: 'synthetic-run',
          },
        }),
      );
    });
  send('event-1', 'Items collected');
  expect(screen.getByRole('link')).toHaveAttribute(
    'href',
    '/?run=synthetic-run',
  );
  send('event-1', 'Duplicate');
  expect(screen.getByRole('status')).toHaveTextContent('Items collected');
  send('event-2', 'Run cancelled');
  expect(screen.getByRole('status')).toHaveTextContent('Run cancelled');
  vi.unstubAllGlobals();
});

test('foreground notices expire after eight seconds', () => {
  vi.useFakeTimers();
  const worker = new EventTarget();
  vi.stubGlobal('navigator', { serviceWorker: worker });
  render(<PushNotice />);
  act(() =>
    worker.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'office-push',
          tag: 'expires',
          title: 'Items collected',
          run_id: 'run',
        },
      }),
    ),
  );
  expect(screen.getByRole('status')).toBeVisible();
  act(() => vi.advanceTimersByTime(8000));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
