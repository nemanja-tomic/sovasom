import { useEffect, useState, type ReactNode } from 'react';
import { DraftContext } from '@/shared/drafts/drafts';
import { SaveContext, type VisitSaves } from '@/shared/drafts/saves';

/** Mount once per authenticated account visit; unmount on any loss of access. */
export function VisitDrafts({
  children,
  administrator = true,
}: {
  children: ReactNode;
  administrator?: boolean;
}) {
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  if (!administrator && 'colleagues' in drafts) {
    const next = { ...drafts };
    delete next.colleagues;
    setDrafts(next);
  }
  const dirty = Object.keys(drafts).length > 0;
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const [saves] = useState<VisitSaves>(() => new Map());
  return (
    <SaveContext value={saves}>
      <DraftContext value={{ drafts, setDrafts }}>{children}</DraftContext>
    </SaveContext>
  );
}
