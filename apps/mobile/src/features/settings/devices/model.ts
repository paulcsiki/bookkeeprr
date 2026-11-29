// Naming and timing helpers for the Devices page (browser sessions).

/** "Firefox on Linux" from a User-Agent string; "Unknown device" when empty. */
export function describeUserAgent(ua: string | null | undefined): string {
  const s = (ua ?? '').trim();
  if (s === '') return 'Unknown device';
  const browser = /bookkeeprr/i.test(s)
    ? 'bookkeeprr app'
    : /Edg(e|A|iOS)?\//.test(s)
      ? 'Edge'
      : /OPR\/|Opera/.test(s)
        ? 'Opera'
        : /Firefox\/|FxiOS\//.test(s)
          ? 'Firefox'
          : /Chrome\/|CriOS\//.test(s)
            ? 'Chrome'
            : /Safari\//.test(s)
              ? 'Safari'
              : null;
  const os = /Windows/.test(s)
    ? 'Windows'
    : /Android/.test(s)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(s)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(s)
          ? 'Mac'
          : /CrOS/.test(s)
            ? 'ChromeOS'
            : /Linux|X11/.test(s)
              ? 'Linux'
              : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? 'Unknown device';
}

/** "Active just now / 2h ago / 3 days ago" for a session's last-seen time. */
export function activeLabel(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'Active';
  const secs = Math.max(0, Math.floor((now - then) / 1000));
  if (secs < 60) return 'Active just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `Active ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Active ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Active ${days} ${days === 1 ? 'day' : 'days'} ago`;
}
