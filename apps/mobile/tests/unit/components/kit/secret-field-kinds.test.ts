import { readFileSync } from 'fs';
import { join } from 'path';

// Which SecretField callers hold a real account password (secure field) and
// which hold a token or API key (self-masking plain input).
const src = join(__dirname, '..', '..', '..', '..', 'src');
const files: Record<string, string> = {
  'features/settings/torrent/TorrentClientCards.tsx': '',
  'screens/settings/LibrarySync.tsx': '',
  'screens/settings/QBittorrent.tsx': '',
  'screens/settings/EditIndexer.tsx': '',
  'screens/settings/MetadataSources.tsx': '',
  'screens/settings/Notifications.tsx': '',
  'features/settings/auth/OidcCard.tsx': '',
  'features/settings/auth/ForwardAuthCard.tsx': '',
  'features/settings/indexers/ProwlarrCard.tsx': '',
};

function usage(): Record<string, 'password' | 'token'> {
  const out: Record<string, 'password' | 'token'> = {};
  for (const f of Object.keys(files)) {
    const code = readFileSync(join(src, f), 'utf8');
    for (const m of code.matchAll(/<SecretField\b([\s\S]*?)\/>/g)) {
      const body = m[1] ?? '';
      const id = /testID=(?:"([^"]+)"|\{`([^`]+)`\})/.exec(body);
      out[(id?.[1] ?? id?.[2]) as string] = /kind="password"/.test(body) ? 'password' : 'token';
    }
  }
  return out;
}

describe('SecretField callers by kind', () => {
  const u = usage();
  it('real account passwords use the secure field', () => {
    for (const id of ['qbt-password', 'rt-password', 'cal-password', 'suwa-password']) {
      expect(u[id]).toBe('password');
    }
  });
  it('API keys, tokens, secrets and URLs use the self-masking input', () => {
    for (const id of [
      'prowlarr-apikey',
      'fwd-secret-value',
      'meta-key-${src.id}',
      'notif-discord-url',
      'notif-apprise-url',
      'oidc-secret',
      'abs-token',
      'ei-apikey',
      'ei-passkey',
      'ei-mamid',
    ]) {
      expect(u[id]).toBe('token');
    }
  });
  it('every caller is classified here (a new SecretField must be decided)', () => {
    expect(Object.keys(u).sort()).toHaveLength(14);
  });
});
