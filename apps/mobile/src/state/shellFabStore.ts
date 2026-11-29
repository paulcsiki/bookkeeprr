import { useEffect } from 'react';
import { create } from 'zustand';
import type { LucideIcon } from 'lucide-react-native';

/** A primary action the Android rail carries (the Library's "Add series"). */
export interface ShellFab {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
}

export const useShellFabStore = create<{ fab: ShellFab | null }>(() => ({ fab: null }));

/**
 * Registers the screen's primary action on the Android tablet rail while the
 * screen is mounted (`null` clears it). Phones and iPads ignore it. Pass a
 * stable `fab` (or memoise it) so the rail does not re-register every render.
 */
export function useShellFab(fab: ShellFab | null): void {
  useEffect(() => {
    useShellFabStore.setState({ fab });
    return () => {
      if (useShellFabStore.getState().fab === fab) useShellFabStore.setState({ fab: null });
    };
  }, [fab]);
}
