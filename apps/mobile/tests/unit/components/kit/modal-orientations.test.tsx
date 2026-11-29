import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { Text } from 'react-native';
import { Sheet } from '@/components/kit';
import { MODAL_ORIENTATIONS } from '@/components/kit/modalOrientations';
import { renderKit } from './helpers';

// An iOS Modal defaults to portrait only: opening one on a landscape iPhone
// flipped the app to portrait, and the device could not rotate while it was
// open (so the resize-safe Sheet never saw a rotation on a phone).
describe('native modals follow the device orientation', () => {
  it('Sheet allows every orientation', async () => {
    const view = await renderKit(
      <Sheet open onClose={() => undefined} label="Name">
        <Text>body</Text>
      </Sheet>,
    );
    // The native Modal host carries the prop through to iOS.
    type Node = { type: string; props: Record<string, unknown>; children: Node[] | null };
    const find = (n: Node | Node[] | null): Node | null => {
      if (n === null || typeof n !== 'object') return null;
      if (Array.isArray(n)) {
        for (const c of n) {
          const r = find(c);
          if (r) return r;
        }
        return null;
      }
      if (n.type === 'Modal' || n.type === 'RCTModalHostView') return n;
      return find(n.children);
    };
    const host = find(view.toJSON() as Node | Node[] | null);
    expect(host?.props.supportedOrientations).toEqual(MODAL_ORIENTATIONS);
    expect(MODAL_ORIENTATIONS).toEqual(
      expect.arrayContaining(['portrait', 'landscape-left', 'landscape-right']),
    );
  });

  it('every <Modal> in src passes supportedOrientations', () => {
    const root = join(__dirname, '../../../../src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.tsx')) files.push(p);
      }
    };
    walk(root);
    const missing: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      // Each `<Modal` opening tag, up to its closing `>` of the props.
      for (const m of src.matchAll(/<Modal\s[\s\S]*?>/g)) {
        if (!m[0].includes('supportedOrientations')) missing.push(f.slice(root.length + 1));
      }
    }
    expect(missing).toEqual([]);
  });
});
