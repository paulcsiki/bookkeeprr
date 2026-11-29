import type { FirstRunPaths } from '@/api/schemas';

/**
 * The first-run wizard's progress, kept outside the screen so an offline blip
 * (OfflineGate swaps the wizard out, then back in) resumes at the same step
 * with what was typed. Memory only, never persisted: it is bound to one server
 * and cleared when setup is launched or the user leaves the wizard.
 */
export interface SetupDraft {
  step: number;
  email: string;
  emailTouched: boolean;
  pw: string;
  pw2: string;
  created: string | null;
  resumed: boolean;
  paths: FirstRunPaths | null;
  media: string;
  checkedPath: string | null;
  qKind: 'qbittorrent' | 'rtorrent';
  rUrl: string;
  rUser: string;
  rPass: string;
  qHost: string;
  qPort: string;
  qUser: string;
  qPass: string;
  qbtOk: string | null;
  suwaOn: boolean;
  suwaUrl: string;
  suwaOk: string | null;
}

let current: { serverUrl: string; draft: SetupDraft } | null = null;

function canonical(serverUrl: string): string {
  return serverUrl.trim().replace(/\/+$/, '').toLowerCase();
}

/** The saved progress for this server, or null. */
export function peekSetupDraft(serverUrl: string): SetupDraft | null {
  return current !== null && current.serverUrl === canonical(serverUrl) ? current.draft : null;
}

export function saveSetupDraft(serverUrl: string, draft: SetupDraft): void {
  current = { serverUrl: canonical(serverUrl), draft };
}

export function clearSetupDraft(): void {
  current = null;
}
