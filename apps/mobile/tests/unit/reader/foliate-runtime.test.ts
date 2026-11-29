import { createHash } from 'node:crypto';
import {
  BOOK_CHUNK_BYTES,
  FOLIATE_BOOTSTRAP_JS,
  buildFoliateHtml,
  foliateConfigJs,
  type FoliateConfig,
} from '@/features/reader/lib/foliate-runtime';

const cfg: FoliateConfig = {
  downloadUrl: 'https://srv.example/api/reader/ebook/7/download',
  resourceToken: 'tok',
  initialFraction: 0.4,
  css: 'body{color:red}</script><script>alert(1)</script>',
  flow: 'paginated',
  margin: 60,
  columns: 0,
};

function scripts(html: string): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>\n/g)].map((m) => m[1]!);
}
function csp(html: string): string {
  return /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!;
}
const sha = (s: string) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

describe('foliate reader document', () => {
  it('admits exactly its two scripts by hash, and nothing else', () => {
    for (const sandboxScripts of [true, false]) {
      const html = buildFoliateHtml({ sandboxScripts, connect: null });
      const [bundle, boot] = scripts(html);
      expect(boot).toBe(FOLIATE_BOOTSTRAP_JS);
      const policy = csp(html);
      const scriptSrc = /script-src ([^;]+)/.exec(policy)![1]!.trim().split(/\s+/);
      expect(scriptSrc.sort()).toEqual([sha(bundle!), sha(boot!)].sort());
      expect(policy).toContain("default-src 'none'");
      expect(policy).not.toMatch(/unsafe-eval|unsafe-inline'? ?;?\s*script|'self'/);
      expect(policy).toContain("object-src 'none'");
      expect(policy).toContain("base-uri 'none'");
    }
  });

  it('may reach only the server online, and no network offline', () => {
    const online = csp(buildFoliateHtml({ sandboxScripts: true, connect: 'https://srv.example' }));
    expect(online).toContain('connect-src blob: data: https://srv.example');
    const offline = csp(buildFoliateHtml({ sandboxScripts: true, connect: null }));
    expect(offline).toMatch(/connect-src blob: data:;/);
    expect(offline).not.toMatch(/file:|\*/);
  });

  it('Android book frames lose allow-scripts; iOS keeps it (WebKit) under the CSP', () => {
    const android = scripts(buildFoliateHtml({ sandboxScripts: false, connect: null }))[0]!;
    expect(android).not.toContain('allow-same-origin allow-scripts');
    expect(android).toContain('"allow-same-origin"');
    const ios = scripts(buildFoliateHtml({ sandboxScripts: true, connect: null }))[0]!;
    expect(ios).toContain('allow-same-origin allow-scripts');
  });

  it('carries no config inline; the injected config cannot be overridden by a book', () => {
    const html = buildFoliateHtml({ sandboxScripts: true, connect: null });
    expect(html).not.toContain('__RD_CFG =');
    const js = foliateConfigJs(cfg);
    expect(() => new Function(js)).not.toThrow();
    expect(js).toContain('window.__RD_CFG = window.__RD_CFG ||');
  });

  it('the bootstrap streams offline books by acknowledged chunks, with no file reads', () => {
    expect(() => new Function(FOLIATE_BOOTSTRAP_JS)).not.toThrow();
    expect(FOLIATE_BOOTSTRAP_JS).not.toContain('XMLHttpRequest');
    expect(FOLIATE_BOOTSTRAP_JS).not.toContain('file:');
    expect(FOLIATE_BOOTSTRAP_JS).toContain("type: 'needBytes'");
    expect(FOLIATE_BOOTSTRAP_JS).toContain("type: 'chunkAck', seq: seq");
    expect(BOOK_CHUNK_BYTES % 3).toBe(0);
  });

  it('hands links out of the book to RN instead of opening them', () => {
    expect(FOLIATE_BOOTSTRAP_JS).toContain("el.addEventListener('external-link'");
    expect(FOLIATE_BOOTSTRAP_JS).toContain('e.preventDefault()');
    expect(FOLIATE_BOOTSTRAP_JS).toContain("type: 'link'");
    expect(FOLIATE_BOOTSTRAP_JS).toContain("cmd.kind === 'setMargin'");
  });

  it('turns taps inside a book section into reader taps (foliate frames swallow them)', () => {
    expect(FOLIATE_BOOTSTRAP_JS).toContain("el.addEventListener('load'");
    expect(FOLIATE_BOOTSTRAP_JS).toContain('frameElement');
    expect(FOLIATE_BOOTSTRAP_JS).toContain("closest('a[href]')");
  });
});
