// Copy helpers for the server and access pages.

const MINUTE = 60_000;

/** "now", "5m ago", "2h ago", "yesterday", "41d ago"; "Never" for no value. */
export function agoLabel(at: string | number | null | undefined, now: number = Date.now()): string {
  if (at === null || at === undefined || at === '') return 'Never';
  const then = typeof at === 'number' ? at : new Date(at).getTime();
  if (Number.isNaN(then)) return 'Never';
  const mins = Math.max(0, Math.floor((now - then) / MINUTE));
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days}d ago`;
}

/** The sign-in method of a user row, as the design words it. */
export const SOURCE_LABEL = {
  local: 'Password',
  oidc: 'OpenID Connect',
  forward_auth: 'Reverse proxy',
} as const;

/** Random initial password from an unambiguous alphabet (no 0/O, 1/l/I). */
export function generatePassword(length = 14): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/** Uptime in seconds as "9d 4h", "4h 12m" or "12m". */
export function uptimeLabel(seconds: number): string {
  const mins = Math.max(0, Math.floor(seconds / 60));
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins % 60}m`;
  return `${mins}m`;
}

export type NoteBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'text'; text: string };

/**
 * A GitHub release body as plain blocks: headings, bullets and paragraphs
 * (inline markdown markers are dropped). The app shows release notes as text,
 * not rendered markdown.
 */
export function releaseNoteBlocks(body: string): NoteBlock[] {
  // Drop paired emphasis and code markers only: a bare underscore is part of
  // the text (env var names such as BOOKKEEPRR_TRUSTED_PROXIES).
  const clean = (s: string) =>
    s
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/(\*\*|__)(.+?)\1/g, '$2')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/(^|[\s(])[*_]([^*_\s][^*_]*)[*_](?=$|[\s).,;:!?])/g, '$1$2')
      .trim();
  const out: NoteBlock[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    const b = /^[-*+]\s+(.*)$/.exec(line);
    if (h) out.push({ kind: 'heading', text: clean(h[1]!) });
    else if (b) out.push({ kind: 'bullet', text: clean(b[1]!) });
    else out.push({ kind: 'text', text: clean(line) });
  }
  return out.filter((blk) => blk.text !== '');
}

/** Bytes as "512 B", "4.0 KiB", "1.2 MiB". */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/** "Today", "Yesterday" or the weekday (within a week), else a short date. */
export function dayLabel(ms: number, now: number = Date.now()): string {
  const startOf = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const days = Math.round((startOf(now) - startOf(ms)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const d = new Date(ms);
  if (days < 7) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
