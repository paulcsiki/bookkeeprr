/**
 * Open-redirect guard for post-login `next` targets: only same-origin relative
 * paths (optionally with a query) are allowed. Anything else becomes '/'.
 */
export function safeNext(next: string | null | undefined): string {
  if (next === null || next === undefined) return '/';
  if (!next.startsWith('/') || next.startsWith('//')) return '/';
  // Browsers treat backslashes as slashes ("/\evil.com" -> "//evil.com"), and
  // control characters can be stripped by URL parsers.
  if (next.includes('\\') || [...next].some((c) => c.charCodeAt(0) < 0x20)) return '/';
  return next;
}
