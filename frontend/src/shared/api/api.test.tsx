import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/shared/api/api';

afterEach(() => vi.unstubAllGlobals());

it('reads the sentence and the code of a rejection from the response body', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json(
      { detail: 'This run could not be found.', code: 'run_not_found' },
      { status: 404 },
    ),
  );
  await expect(api.runDetail('unknown')).rejects.toMatchObject({
    status: 404,
    message: 'This run could not be found.',
    code: 'run_not_found',
  });
});

it('has no code when the response is not an application error', async () => {
  vi.stubGlobal(
    'fetch',
    async () => new Response('Bad gateway', { status: 502 }),
  );
  await expect(api.runDetail('unknown')).rejects.toMatchObject({
    status: 502,
    message: 'Could not reach the office. Try again.',
    code: undefined,
  });
});
