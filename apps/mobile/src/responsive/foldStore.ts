import { create } from 'zustand';
import { parseFoldingFeature, type FoldRaw } from './fold';

interface FoldStoreState {
  /** Latest folding feature from the native source; `null` = none / no signal. */
  raw: FoldRaw | null;
  /** Accepts a raw native payload (validated) or `null`. */
  setRaw: (input: unknown) => void;
}

/** What the native fold source and the tests write to; `useFoldPosture` reads it. */
export const useFoldStore = create<FoldStoreState>((set) => ({
  raw: null,
  setRaw: (input) => set({ raw: parseFoldingFeature(input) }),
}));
