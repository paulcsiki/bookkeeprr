import { create } from 'zustand';

/**
 * A requested rename preview from the "Rename files" toast: one series (the
 * series screen opens its rename sheet) or the whole library (the host opens
 * Rename all). Cleared by whoever consumes it.
 */
export const useRenamePrompt = create<{ seriesId: number | null; all: boolean }>(() => ({
  seriesId: null,
  all: false,
}));

export const requestSeriesRename = (seriesId: number) =>
  useRenamePrompt.setState({ seriesId, all: false });
export const requestRenameAll = () => useRenamePrompt.setState({ all: true, seriesId: null });
export const clearSeriesRename = () => useRenamePrompt.setState({ seriesId: null });
export const clearRenameAll = () => useRenamePrompt.setState({ all: false });
