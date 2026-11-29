import fs from 'fs';
import path from 'path';

/**
 * Every `<TextInput` in the app must set `disableFullscreenUI`: on Android
 * keyboards that use the fullscreen "extract" editor in landscape, a field
 * without it hides the whole screen. This scan stops a new field from missing it.
 */
function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.tsx$/.test(e.name)) out.push(p);
  }
  return out;
}

/** The text of the JSX opening tag starting at `start` (balanced braces). */
function openingTag(src: string, start: number): string {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0 && src[i - 1] !== '=') return src.slice(start, i + 1);
  }
  return src.slice(start);
}

it('every TextInput element disables the Android fullscreen editor', () => {
  const missing: string[] = [];
  for (const f of files(path.join(__dirname, '../../../src'))) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/<TextInput(?=[\s/])/g)) {
      if (!openingTag(src, m.index).includes('disableFullscreenUI')) {
        const line = src.slice(0, m.index).split('\n').length;
        missing.push(`${path.relative(process.cwd(), f)}:${line}`);
      }
    }
  }
  expect(missing).toEqual([]);
});
