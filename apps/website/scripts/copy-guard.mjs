// Copy guard: fails when website source contains characters or strings the
// public copy must never carry. Prints file:line for every hit and exits 1.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'src');
const TEXT_EXT = /\.(tsx?|jsx?|mjs|cjs|css|md|mdx|json|html|txt)$/;

const rules = [
  { name: 'em dash', test: (l) => l.includes('—') },
  { name: 'en dash', test: (l) => l.includes('–') },
  { name: 'emoji', test: (l) => /\p{Extended_Pictographic}/u.test(l) },
  { name: 'storage.magicpath.ai URL', test: (l) => l.includes('storage.magicpath.ai') },
  { name: 'FileList', test: (l) => l.includes('FileList') },
  { name: 'hardcoded version v1.1.1', test: (l) => l.includes('v1.1.1') },
];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (TEXT_EXT.test(name)) yield p;
  }
}

let failures = 0;
for (const file of walk(srcDir)) {
  const rel = relative(root, file).split('\\').join('/');
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const rule of rules) {
      if (rule.test(line)) {
        console.error(`${rel}:${i + 1}: ${rule.name}`);
        failures++;
      }
    }
  });
}
if (failures > 0) {
  console.error(`copy-guard: ${failures} problem(s) found`);
  process.exit(1);
}
process.stdout.write('copy-guard: ok\n');
