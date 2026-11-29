/**
 * A short human label for a session's User-Agent ("Chrome on Linux"), plus a
 * coarse device kind for the icon. Best effort: unknown agents fall back to a
 * neutral label rather than the raw string.
 */
export type UaLabel = { name: string; kind: 'desktop' | 'phone' | 'tablet' | 'unknown' };

function browserOf(ua: string): string | null {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\/|CriOS\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return null;
}

function osOf(ua: string): { os: string; kind: UaLabel['kind'] } | null {
  if (/iPad/.test(ua)) return { os: 'iPad', kind: 'tablet' };
  if (/iPhone/.test(ua)) return { os: 'iPhone', kind: 'phone' };
  if (/Android/.test(ua)) return { os: 'Android', kind: /Mobile/.test(ua) ? 'phone' : 'tablet' };
  if (/Mac OS X|Macintosh/.test(ua)) return { os: 'macOS', kind: 'desktop' };
  if (/Windows/.test(ua)) return { os: 'Windows', kind: 'desktop' };
  if (/CrOS/.test(ua)) return { os: 'ChromeOS', kind: 'desktop' };
  if (/Linux/.test(ua)) return { os: 'Linux', kind: 'desktop' };
  return null;
}

export function userAgentLabel(ua: string | null | undefined): UaLabel {
  if (ua === null || ua === undefined || ua.trim() === '') {
    return { name: 'Unknown device', kind: 'unknown' };
  }
  const browser = browserOf(ua);
  const os = osOf(ua);
  if (browser !== null && os !== null) return { name: `${browser} on ${os.os}`, kind: os.kind };
  if (os !== null) return { name: os.os, kind: os.kind };
  if (browser !== null) return { name: browser, kind: 'desktop' };
  return { name: 'Unknown device', kind: 'unknown' };
}
