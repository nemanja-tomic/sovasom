import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';

// Memory only. Callers must store only non-credential form fields, keyed by edited entity.
export const DraftContext = createContext<{
  drafts: Record<string, unknown>;
  setDrafts: Dispatch<SetStateAction<Record<string, unknown>>>;
} | null>(null);

export function useVisitDraft<T>(
  key: string,
): [T | undefined, Dispatch<SetStateAction<T | undefined>>] {
  const context = useContext(DraftContext);
  const [local, setLocal] = useState<T>();
  if (!context) return [local, setLocal];
  return [
    context.drafts[key] as T | undefined,
    (next) =>
      context.setDrafts((previous) => {
        const value =
          typeof next === 'function'
            ? (next as (value: T | undefined) => T | undefined)(
                previous[key] as T | undefined,
              )
            : next;
        const updated = { ...previous };
        if (value === undefined) delete updated[key];
        else updated[key] = value;
        return updated;
      }),
  ];
}
