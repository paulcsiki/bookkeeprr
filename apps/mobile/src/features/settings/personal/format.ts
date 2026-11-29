// Copy helpers for the personal pages (API keys, AI agents).

import type { AgentAccess } from '@/api/schemas';

const MINUTE = 60_000;

/** "Used 4m ago", "Used yesterday", "Never used". */
export function usedLabel(iso: string | null, now: number = Date.now()): string {
  if (iso === null) return 'Never used';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'Used';
  const mins = Math.max(0, Math.floor((now - then) / MINUTE));
  if (mins < 1) return 'Used just now';
  if (mins < 60) return `Used ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Used ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'Used yesterday' : `Used ${days} days ago`;
}

/** "Expires Feb 3, 2027", or "Expired" once it has passed. */
export function expiresLabel(iso: string, now: number = Date.now()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 'Expires';
  if (at.getTime() <= now) return 'Expired';
  return `Expires ${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

export const ACCESS_LABEL: Record<AgentAccess, string> = {
  full: 'Read and manage library',
  read: 'Read only',
};

/** The first characters of a key plus a mask, e.g. "bkr_7Hq2••••". */
export function maskedKey(prefix: string): string {
  return `${prefix}••••`;
}
