import { createContext, useContext, type ReactNode } from 'react';

/**
 * Room the tablet shell's own chrome takes inside the content area, provided to
 * every screen below it.
 *   top       reserved for the shell's top row. The iPad row is in flow above
 *             the content, so this is 0 today; kept for under-scroll layouts.
 *   trailing  Android: the Activity button and avatar float over the top-trailing
 *             corner, so page header rows keep this much free on their trailing
 *             side (the designs' `t-hdr`).
 * Outside the tablet shell (phones, onboarding, tests) both are 0.
 */
export interface ShellInsets {
  top: number;
  trailing: number;
}

const NONE: ShellInsets = { top: 0, trailing: 0 };
const Ctx = createContext<ShellInsets>(NONE);

/** Trailing room for the Android tablet's Activity + avatar (two 44dp buttons, gap, margin). */
export const SHELL_TRAILING_ANDROID = 112;

export function ShellInsetsProvider({
  value,
  children,
}: {
  value: ShellInsets;
  children: ReactNode;
}) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useShellInsets(): ShellInsets {
  return useContext(Ctx);
}
