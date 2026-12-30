import { createContext, useContext, useState, type Dispatch, type ReactNode } from 'react';

// Keep only the selection above the two interchangeable map engines.
// Neither the previous canvas nor the previous GPS feed needs to stay alive.
type Picked = { stop: number | null; vehicle: string | null } | null;
const LineSelection = createContext<[Picked, Dispatch<Picked>] | null>(null);

export function LineSelectionProvider({ children }: { children: ReactNode }) {
  const state = useState<Picked>(null);
  return <LineSelection.Provider value={state}>{children}</LineSelection.Provider>;
}

export function useLineSelection(fromDetail?: boolean) {
  const shared = useContext(LineSelection);
  const local = useState<Picked>(null);
  return fromDetail && shared ? shared : local;
}
