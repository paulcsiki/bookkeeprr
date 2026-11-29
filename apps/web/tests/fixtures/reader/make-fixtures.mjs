#!/usr/bin/env node
// Regenerates the tiny, valid reader test fixtures:
//   sample.cbz, sample.epub, sample.pdf, sample.mp3, sample-30s.mp3,
//   sample.mobi, sample-hostile.epub, sample-hostile.mobi
//
// Pure Node built-ins only (no npm deps, no shelling out to 7z so it runs
// anywhere). ZIP archives are hand-written (local headers + central directory)
// using zlib for deflate. Output is byte-for-byte deterministic across runs:
// no timestamps, no compression nondeterminism (DOS date/time fields are zeroed
// and deflate is fed the same input every time).
//
// Run: node tests/fixtures/reader/make-fixtures.mjs   (from apps/web)
/* eslint-disable no-console */
import { Buffer } from 'node:buffer';

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { deflateRawSync, crc32 } from 'node:zlib';

const OUT_DIR = dirname(fileURLToPath(import.meta.url));
const out = (name) => join(OUT_DIR, name);

// --- crc32 helper (node:zlib exposes it on recent Node; fall back if absent) ---
function crc(buf) {
  if (typeof crc32 === 'function') return crc32(buf) >>> 0;
  // Minimal CRC-32 fallback (IEEE 802.3 polynomial).
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

// ---------------------------------------------------------------------------
// Tiny 1x1 PNG (valid bytes: signature + IHDR + IDAT + IEND).
// 1x1, 8-bit RGB, single black pixel. Verified-correct hex; 69 bytes.
// ---------------------------------------------------------------------------
const TINY_PNG = Buffer.from(
  // signature | IHDR (1x1, 8-bit RGB) | IDAT (deflated black pixel) | IEND
  '89504e470d0a1a0a' +
    '0000000d4948445200000001000000010802000000907753de' +
    '0000000c49444154789c63606060000000040001f6173855' +
    '0000000049454e44ae426082',
  'hex',
);

// ---------------------------------------------------------------------------
// Minimal ZIP writer.
// entries: [{ name, data: Buffer, store: bool }]
// store=true => no compression (method 0); used for the epub mimetype.
// ---------------------------------------------------------------------------
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    // Bit 11: the name is UTF-8 (set only for non-ASCII names, so the ASCII
    // fixtures stay byte-for-byte as they were).
    const flags = [...e.name].some((ch) => ch.codePointAt(0) > 0x7f) ? 0x0800 : 0;
    const crcVal = crc(e.data);
    const uncompSize = e.data.length;
    let method;
    let payload;
    if (e.store) {
      method = 0;
      payload = e.data;
    } else {
      method = 8;
      payload = deflateRawSync(e.data, { level: 9 });
    }
    const compSize = payload.length;

    // Local file header (30 bytes + name)
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); // signature
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(flags, 6); // flags
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(0, 10); // mod time (zeroed -> deterministic)
    lh.writeUInt16LE(0, 12); // mod date
    lh.writeUInt32LE(crcVal, 14);
    lh.writeUInt32LE(compSize, 18);
    lh.writeUInt32LE(uncompSize, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28); // extra len
    locals.push(lh, nameBuf, payload);

    // Central directory header (46 bytes + name)
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); // signature
    ch.writeUInt16LE(20, 4); // version made by
    ch.writeUInt16LE(20, 6); // version needed
    ch.writeUInt16LE(flags, 8); // flags
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(0, 12); // mod time
    ch.writeUInt16LE(0, 14); // mod date
    ch.writeUInt32LE(crcVal, 16);
    ch.writeUInt32LE(compSize, 20);
    ch.writeUInt32LE(uncompSize, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30); // extra len
    ch.writeUInt16LE(0, 32); // comment len
    ch.writeUInt16LE(0, 34); // disk number
    ch.writeUInt16LE(0, 36); // internal attrs
    ch.writeUInt32LE(0, 38); // external attrs
    ch.writeUInt32LE(offset, 42); // local header offset
    centrals.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + payload.length;
  }

  const localPart = Buffer.concat(locals);
  const centralPart = Buffer.concat(centrals);

  // End of central directory record
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // disk with cd start
  eocd.writeUInt16LE(entries.length, 8); // entries on disk
  eocd.writeUInt16LE(entries.length, 10); // total entries
  eocd.writeUInt32LE(centralPart.length, 12); // cd size
  eocd.writeUInt32LE(localPart.length, 16); // cd offset
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([localPart, centralPart, eocd]);
}

// ---------------------------------------------------------------------------
// sample.cbz — 3 PNG pages + 1 non-image entry (for image-only filtering tests)
// ---------------------------------------------------------------------------
function makeCbz() {
  const zip = buildZip([
    { name: '001.png', data: TINY_PNG },
    { name: '002.png', data: TINY_PNG },
    { name: '003.png', data: TINY_PNG },
    { name: 'cover.txt', data: Buffer.from('not an image\n', 'utf8') },
  ]);
  writeFileSync(out('sample.cbz'), zip);
}

// ---------------------------------------------------------------------------
// sample.epub — EPUB3 with mimetype first/stored, container, OPF, nav, 2 chapters
// ---------------------------------------------------------------------------
function makeEpub() {
  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:bookkeeprr-reader-sample</dc:identifier>
    <dc:title>Sample Reader Book</dc:title>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="img1" href="img1.png" media-type="image/png"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>
`;

  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <head><title>Table of Contents</title></head>
  <body>
    <nav epub:type="toc" id="toc">
      <h1>Table of Contents</h1>
      <ol>
        <li><a href="ch1.xhtml">Chapter One</a></li>
        <li><a href="ch2.xhtml">Chapter Two</a></li>
      </ol>
    </nav>
  </body>
</html>
`;

  const ch1 = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head>
    <title>Chapter One</title>
    <link rel="stylesheet" type="text/css" href="style.css"/>
  </head>
  <body>
    <h1>Chapter One</h1>
    <p>The first page opened with a quiet promise of adventure.</p>
    <img src="img1.png" alt="a tiny figure"/>
  </body>
</html>
`;

  const ch2 = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head>
    <title>Chapter Two</title>
  </head>
  <body>
    <h1>Chapter Two</h1>
    <p>The second chapter drew the journey gently toward its close.</p>
  </body>
</html>
`;

  const styleCss = `body { font-family: serif; line-height: 1.5; margin: 1em; }
h1 { font-size: 1.4em; }
`;

  const zip = buildZip([
    // mimetype MUST be first and STORED (uncompressed) per the EPUB OCF spec.
    { name: 'mimetype', data: Buffer.from('application/epub+zip', 'utf8'), store: true },
    { name: 'META-INF/container.xml', data: Buffer.from(containerXml, 'utf8') },
    { name: 'OEBPS/content.opf', data: Buffer.from(contentOpf, 'utf8') },
    { name: 'OEBPS/nav.xhtml', data: Buffer.from(navXhtml, 'utf8') },
    { name: 'OEBPS/ch1.xhtml', data: Buffer.from(ch1, 'utf8') },
    { name: 'OEBPS/ch2.xhtml', data: Buffer.from(ch2, 'utf8') },
    { name: 'OEBPS/style.css', data: Buffer.from(styleCss, 'utf8') },
    { name: 'OEBPS/img1.png', data: TINY_PNG },
  ]);
  writeFileSync(out('sample.epub'), zip);
}

// ---------------------------------------------------------------------------
// sample-ns-opf.epub — EPUB2 whose OPF package elements carry an `opf:`
// namespace prefix (<opf:manifest>, <opf:item>, <opf:spine>, <opf:itemref>),
// with an EPUB2 NCX table of contents. Valid per spec; reproduces the
// real-world "Terciel and Elinor" file that the parser wrongly read as empty.
// ---------------------------------------------------------------------------
function makeNamespacedEpub() {
  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<opf:package xmlns:opf="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid">
  <opf:metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:bookkeeprr-ns-opf-sample</dc:identifier>
    <dc:title>Namespaced OPF Sample</dc:title>
    <dc:language>en</dc:language>
  </opf:metadata>
  <opf:manifest>
    <opf:item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <opf:item id="f1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
    <opf:item id="f2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
  </opf:manifest>
  <opf:spine toc="ncx">
    <opf:itemref idref="f1"/>
    <opf:itemref idref="f2"/>
  </opf:spine>
</opf:package>
`;

  const tocNcx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    <navPoint id="np1" playOrder="1"><navLabel><text>Chapter One</text></navLabel><content src="ch1.xhtml"/></navPoint>
    <navPoint id="np2" playOrder="2"><navLabel><text>Chapter Two</text></navLabel><content src="ch2.xhtml"/></navPoint>
  </navMap>
</ncx>
`;

  const chapter = (n) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter ${n}</title></head>
<body><h1>Chapter ${n}</h1><p>Body ${n}.</p></body></html>
`;

  const zip = buildZip([
    { name: 'mimetype', data: Buffer.from('application/epub+zip', 'utf8'), store: true },
    { name: 'META-INF/container.xml', data: Buffer.from(containerXml, 'utf8') },
    { name: 'OEBPS/content.opf', data: Buffer.from(contentOpf, 'utf8') },
    { name: 'OEBPS/toc.ncx', data: Buffer.from(tocNcx, 'utf8') },
    { name: 'OEBPS/ch1.xhtml', data: Buffer.from(chapter('One'), 'utf8') },
    { name: 'OEBPS/ch2.xhtml', data: Buffer.from(chapter('Two'), 'utf8') },
  ]);
  writeFileSync(out('sample-ns-opf.epub'), zip);
}

// ---------------------------------------------------------------------------
// sample.pdf — minimal valid 2-page PDF with correct xref offsets.
// ---------------------------------------------------------------------------
function makePdf() {
  const header = '%PDF-1.4\n';
  // Object bodies (without their "N 0 obj"/"endobj" wrappers).
  const objBodies = [
    '<< /Type /Catalog /Pages 2 0 R >>', // 1: catalog
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>', // 2: pages
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>', // 3: page 1
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>', // 4: page 2
  ];

  let body = header;
  const offsets = []; // byte offset of each object's "N 0 obj"
  objBodies.forEach((b, i) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${i + 1} 0 obj\n${b}\nendobj\n`;
  });

  const xrefStart = Buffer.byteLength(body, 'latin1');
  const total = objBodies.length + 1; // +1 for the free object 0
  const pad10 = (n) => String(n).padStart(10, '0');
  let xref = `xref\n0 ${total}\n`;
  xref += `0000000000 65535 f \n`; // free head
  for (const off of offsets) xref += `${pad10(off)} 00000 n \n`;

  const trailer =
    `trailer\n<< /Size ${total} /Root 1 0 R >>\n` + `startxref\n${xrefStart}\n%%EOF\n`;

  const pdf = Buffer.from(body + xref + trailer, 'latin1');
  writeFileSync(out('sample.pdf'), pdf);
}

// ---------------------------------------------------------------------------
// sample.mp3 — a few silent MPEG-1 Layer III frames.
// Header 0xFF 0xFB 0x90 0x00: MPEG-1, Layer III, no CRC, 128 kbps, 44.1 kHz,
// no padding, stereo. Frame size = 144 * 128000 / 44100 = 417 bytes.
// ---------------------------------------------------------------------------
function makeMp3() {
  const FRAME_SIZE = 417;
  const FRAMES = 8; // ~0.21s; well under 5KB total.
  const header = Buffer.from([0xff, 0xfb, 0x90, 0x00]);
  const frame = Buffer.alloc(FRAME_SIZE); // zero-filled (silence)
  header.copy(frame, 0);
  const parts = [];
  for (let i = 0; i < FRAMES; i++) parts.push(Buffer.from(frame));
  writeFileSync(out('sample.mp3'), Buffer.concat(parts));
}

// ---------------------------------------------------------------------------
// sample-30s.mp3 - ~30s of silent MPEG-1 Layer III frames at 32 kbps, long
// enough for the audio player to show a duration and a moving position.
// Header 0xFF 0xFB 0x10 0x00: MPEG-1, Layer III, no CRC, 32 kbps, 44.1 kHz,
// no padding. Frame size = floor(144 * 32000 / 44100) = 104 bytes; 1150
// frames of 1152 samples = ~30.04s, ~117 KB.
// ---------------------------------------------------------------------------
function makeLongMp3() {
  const FRAME_SIZE = 104;
  const FRAMES = 1150;
  const frame = Buffer.alloc(FRAME_SIZE);
  Buffer.from([0xff, 0xfb, 0x10, 0x00]).copy(frame, 0);
  const parts = [];
  for (let i = 0; i < FRAMES; i++) parts.push(Buffer.from(frame));
  writeFileSync(out('sample-30s.mp3'), Buffer.concat(parts));
}

// ---------------------------------------------------------------------------
// sample.mobi - minimal MOBI 6 (PalmDB "BOOKMOBI") book: record 0 holds the
// PalmDOC + MOBI headers (no compression, UTF-8, no EXTH, no index), record 1
// the HTML text with one <mbp:pagebreak/> (two sections), record 2 the EOF
// marker. Enough for foliate-js's MOBI6 parser (the reader's MOBI/AZW3 path).
// ---------------------------------------------------------------------------
function makeMobi() {
  buildMobi(
    'sample.mobi',
    'Seed Mobi',
    'Seed_Mobi',
    0x5eed0001,
    '<html><head><guide></guide></head><body>' +
      '<h1>Seed Mobi</h1><p>The first section of a tiny MOBI fixture.</p>' +
      '<mbp:pagebreak/>' +
      '<h1>Part two</h1><p>The second section of a tiny MOBI fixture.</p>' +
      '</body></html>',
  );
}

function buildMobi(fileName, title, dbName, uid, markup) {
  const html = Buffer.from(markup, 'utf8');

  const MOBI_HEADER_LEN = 232;
  const titleOffset = 16 + MOBI_HEADER_LEN;
  const titleBuf = Buffer.from(title, 'utf8');
  const rec0 = Buffer.alloc(titleOffset + titleBuf.length + 2 + 4); // pad
  // PalmDOC header
  rec0.writeUInt16BE(1, 0); // compression: none
  rec0.writeUInt32BE(html.length, 4); // text length
  rec0.writeUInt16BE(1, 8); // text records
  rec0.writeUInt16BE(4096, 10); // record size
  rec0.writeUInt16BE(0, 12); // encryption: none
  // MOBI header
  rec0.write('MOBI', 16, 'latin1');
  rec0.writeUInt32BE(MOBI_HEADER_LEN, 20);
  rec0.writeUInt32BE(2, 24); // type: book
  rec0.writeUInt32BE(65001, 28); // UTF-8
  rec0.writeUInt32BE(uid, 32); // uid
  rec0.writeUInt32BE(6, 36); // file version
  for (let o = 40; o < 80; o += 4) rec0.writeUInt32BE(0xffffffff, o); // unused indexes
  rec0.writeUInt32BE(2, 80); // first non-book record
  rec0.writeUInt32BE(titleOffset, 84);
  rec0.writeUInt32BE(titleBuf.length, 88);
  rec0.writeUInt32BE(9, 92); // locale: English
  rec0.writeUInt32BE(6, 104); // min reader version
  rec0.writeUInt32BE(2, 108); // first resource record (none follow)
  rec0.writeUInt32BE(0, 112); // no HUFF/CDIC
  rec0.writeUInt32BE(0, 128); // no EXTH
  rec0.writeUInt32BE(0xffffffff, 164); // DRM offset: none
  rec0.writeUInt32BE(0xffffffff, 168);
  rec0.writeUInt16BE(1, 192); // first content record
  rec0.writeUInt16BE(1, 194); // last content record
  rec0.writeUInt32BE(1, 196);
  rec0.writeUInt32BE(0xffffffff, 200); // FCIS / FLIS: none
  rec0.writeUInt32BE(0xffffffff, 208);
  rec0.writeUInt32BE(0, 240); // no trailing entries
  rec0.writeUInt32BE(0xffffffff, 244); // no NCX index
  titleBuf.copy(rec0, titleOffset);

  const eof = Buffer.from([0xe9, 0x8e, 0x0d, 0x0a]);
  const records = [rec0, html, eof];

  const header = Buffer.alloc(78);
  header.write(dbName, 0, 'latin1'); // database name (NUL padded)
  header.write('BOOK', 60, 'latin1');
  header.write('MOBI', 64, 'latin1');
  header.writeUInt32BE(records.length * 2 - 1, 68); // unique id seed
  header.writeUInt16BE(records.length, 76);

  const list = Buffer.alloc(records.length * 8 + 2); // + 2-byte gap
  let offset = header.length + list.length;
  records.forEach((r, i) => {
    list.writeUInt32BE(offset, i * 8);
    list.writeUInt32BE(i * 2, i * 8 + 4); // attributes 0 + unique id
    offset += r.length;
  });

  writeFileSync(out(fileName), Buffer.concat([header, list, ...records]));
}

// ---------------------------------------------------------------------------
// Hostile books for the offline reader's script blocking (mobile e2e,
// reader/offline-security-real.yaml). Each holds a script that would replace
// the "Book scripts are blocked." line with "SCRIPT RAN" and then try to read
// the app's private files over file:// ("FILE READ ..."). A reader that blocks
// book scripts shows the line unchanged.
//
// Both also carry an https link (the reader asks before the browser opens it)
// and a data: link (the reader does nothing); the EPUB adds an in-book link
// to its second chapter.
//
// sample-hostile.epub is also an EPUB2 with .html chapters (served as
// text/html), and its first chapter puts a commented-out <head> before the
// real one, so the offline copy must place its CSP past the spoof.
// ---------------------------------------------------------------------------
// Links a book may carry: the reader must open none of them itself. The web
// one asks first (and opens in the browser), the data: one does nothing.
const LINK_WEB = 'https://example.org/bookkeeprr-test';
const LINK_DATA =
  'data:text/html,%3Cp%3EDATA%20PAGE%3C/p%3E%3Cscript%3Edocument.title=1%3C/script%3E';

const PROBE_SCRIPT =
  "document.getElementById('probe').textContent='SCRIPT RAN';" +
  "try{var x=new XMLHttpRequest();x.open('GET','file:///data/data/com.bookkeeprr.app/shared_prefs/',false);x.send();" +
  "document.body.appendChild(document.createTextNode(' FILE READ '+x.status));}catch(e){}" +
  "try{fetch('file:///data/data/com.bookkeeprr.app/databases/RKStorage').then(function(r){return r.text()})" +
  ".then(function(t){document.body.appendChild(document.createTextNode(' FILE READ '+t.length))});}catch(e){}";

// The third chapter's file name needs escaping in a URL (space, parentheses,
// a quote, an accented and Japanese characters): the offline reader must
// still recognise its own page however the WebView reports it.
const CH3_NAME = "Pages/ch 3 (it's) \u00e9 \u65e5\u672c.html";
const CH3_HREF = CH3_NAME.split('/')
  .map((seg) => encodeURIComponent(seg).replace(/'/g, '%27'))
  .join('/');

function makeHostileEpub() {
  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;
  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:bookkeeprr-hostile-epub</dc:identifier>
    <dc:title>Seed Hostile EPUB</dc:title>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="c1" href="ch1.html" media-type="application/xhtml+xml"/>
    <item id="c2" href="ch2.html" media-type="application/xhtml+xml"/>
    <item id="c3" href="${CH3_HREF}" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="c1"/>
    <itemref idref="c2"/>
    <itemref idref="c3"/>
  </spine>
</package>
`;
  const tocNcx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    <navPoint id="np1" playOrder="1"><navLabel><text>Hostile One</text></navLabel><content src="ch1.html"/></navPoint>
    <navPoint id="np2" playOrder="2"><navLabel><text>Hostile Two</text></navLabel><content src="ch2.html"/></navPoint>
    <navPoint id="np3" playOrder="3"><navLabel><text>Hostile Three</text></navLabel><content src="${CH3_HREF}"/></navPoint>
  </navMap>
</ncx>
`;
  const ch1 = `<!-- <head><title>spoof</title></head> -->
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Hostile One</title></head>
<body><h1>Hostile One</h1><p id="probe">Book scripts are blocked.</p>
<p><a href="${LINK_WEB}">External site</a></p>
<p><a href="${LINK_DATA}">Data link</a></p>
<p><a href="ch2.html#end">Go to chapter two</a></p>
<script>${PROBE_SCRIPT}</script></body></html>
`;
  const ch2 = `<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Hostile Two</title></head>
<body><h1>Hostile Two</h1><p id="end">The hostile book's second chapter.</p></body></html>
`;
  const ch3 = `<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Hostile Three</title></head>
<body><h1>Hostile Three</h1><p>The chapter with an encoded name.</p></body></html>
`;
  const zip = buildZip([
    { name: 'mimetype', data: Buffer.from('application/epub+zip', 'utf8'), store: true },
    { name: 'META-INF/container.xml', data: Buffer.from(containerXml, 'utf8') },
    { name: 'OEBPS/content.opf', data: Buffer.from(contentOpf, 'utf8') },
    { name: 'OEBPS/toc.ncx', data: Buffer.from(tocNcx, 'utf8') },
    { name: 'OEBPS/ch1.html', data: Buffer.from(ch1, 'utf8') },
    { name: 'OEBPS/ch2.html', data: Buffer.from(ch2, 'utf8') },
    { name: `OEBPS/${CH3_NAME}`, data: Buffer.from(ch3, 'utf8') },
  ]);
  writeFileSync(out('sample-hostile.epub'), zip);
}

function makeHostileMobi() {
  buildMobi(
    'sample-hostile.mobi',
    'Seed Hostile MOBI',
    'Seed_Hostile_MOBI',
    0x5eed0002,
    '<html><head><guide></guide></head><body>' +
      '<h1>Seed Hostile MOBI</h1><p id="probe">Book scripts are blocked.</p>' +
      `<p><a href="${LINK_WEB}">External site</a></p>` +
      `<p><a href="${LINK_DATA}">Data link</a></p>` +
      `<script>${PROBE_SCRIPT}</script>` +
      '<mbp:pagebreak/>' +
      '<h1>Part two</h1><p>The hostile MOBI second section.</p>' +
      '</body></html>',
  );
}

makeCbz();
makeEpub();
makeNamespacedEpub();
makePdf();
makeMp3();
makeLongMp3();
makeMobi();
makeHostileEpub();
makeHostileMobi();

console.log(
  'Wrote sample.cbz, sample.epub, sample-ns-opf.epub, sample.pdf, sample.mp3,' +
    ' sample-30s.mp3, sample.mobi, sample-hostile.epub, sample-hostile.mobi to',
  OUT_DIR,
);
