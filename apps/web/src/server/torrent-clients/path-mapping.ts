import path from 'node:path/posix';

export type PathMapping = { remote: string; local: string };

function normalise(p: string): string {
  const resolved = path.normalize(p);
  return resolved.length > 1 && resolved.endsWith('/') ? resolved.slice(0, -1) : resolved;
}

/**
 * Rewrites a path reported by a torrent client (remote view) into the path
 * bookkeeprr sees locally. The longest matching remote prefix wins; a prefix
 * only matches on a segment boundary. Unmatched paths are returned unchanged.
 */
export function mapClientPath(p: string, mappings: PathMapping[]): string {
  const target = normalise(p);
  let best: { remote: string; local: string } | undefined;
  for (const mapping of mappings) {
    const remote = normalise(mapping.remote);
    const matches = target === remote || target.startsWith(remote === '/' ? '/' : `${remote}/`);
    if (matches && (!best || remote.length > best.remote.length)) {
      best = { remote, local: normalise(mapping.local) };
    }
  }
  if (!best) return p;
  const rest = target.slice(best.remote.length);
  if (rest === '') return best.local;
  return best.local === '/' ? rest : `${best.local}${rest}`;
}
