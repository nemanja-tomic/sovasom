import { createContext } from 'react';

/** Memory only. Keeps each run's request save alive across screens within one account visit. */
export type VisitSaves = Map<string, unknown>;
export const SaveContext = createContext<VisitSaves | null>(null);
