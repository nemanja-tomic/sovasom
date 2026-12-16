import { useEffect } from 'react';
import type { RunDetail } from '@/shared/api/api';
import { navigate } from '@/shared/navigation/navigation';

/** Legacy `/runs/<id>/shopping` links land on Office runs, or the run's summary once it has ended. */
export function ShoppingRedirect({
  id,
  load,
}: {
  id: string;
  load: (id: string) => Promise<RunDetail>;
}) {
  useEffect(() => {
    let live = true;
    async function redirect() {
      const ended = await load(id).then(
        ({ run }) => run.status === 'collected' || run.status === 'cancelled',
        () => false,
      );
      if (live) navigate(ended ? `/runs/${id}` : '/runs', true);
    }
    void redirect();
    return () => {
      live = false;
    };
  }, [id, load]);
  return <p role="status">Opening Office runs…</p>;
}
