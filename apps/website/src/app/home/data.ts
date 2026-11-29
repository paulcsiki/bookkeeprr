import { LATEST_MOBILE_APP } from '@bookkeeprr/logic';
import { COVERS } from './covers';

export { COVERS };

export type ContentType = 'manga' | 'comic' | 'novel' | 'ebook' | 'audio';
export type DotState = 'complete' | 'missing' | 'downloading' | 'error';

export const TYPE_LABEL: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comic',
  novel: 'Novel',
  ebook: 'eBook',
  audio: 'Audio',
};

export const TYPE_VAR: Record<ContentType, string> = {
  manga: 'var(--manga)',
  comic: 'var(--comic)',
  novel: 'var(--novel)',
  ebook: 'var(--ebook)',
  audio: 'var(--audio)',
};

export const DOT_META: Record<DotState, { label: string; color: string }> = {
  complete: { label: 'Complete', color: 'var(--ok)' },
  missing: { label: 'Missing', color: 'var(--warn)' },
  downloading: { label: 'Downloading', color: 'var(--info)' },
  error: { label: 'Error', color: 'var(--err)' },
};

/** Display label for a version string, with a single leading v. */
export const versionLabel = (version: string) => `v${version.replace(/^v/, '')}`;

export const LINKS = {
  github: 'https://github.com/paulcsiki/bookkeeprr',
  docs: '/docs/api/',
  discord: 'https://www.bookkeeprr.com/discord',
  appStore: LATEST_MOBILE_APP.appStoreUrl,
  googlePlay: LATEST_MOBILE_APP.playStoreUrl,
  demo: '#demo',
};

export const NAV = [
  { id: 'features', label: 'Features' },
  { id: 'apps', label: 'Apps' },
  { id: 'self-host', label: 'Self-host' },
  { id: 'faq', label: 'FAQ' },
];

export type TypeInfo = {
  key: ContentType;
  tab: string;
  headline: string;
  body: string;
  tracks: string;
  formats: string[];
  metadata: string[];
  sources: string;
  file: string;
  cards: { title: string; cover: string; state: DotState; line: string; fresh?: string }[];
};

export const TYPES: TypeInfo[] = [
  {
    key: 'manga',
    tab: 'Manga',
    headline: 'Volumes and chapters, kept in order.',
    body: 'Follow a series by volume, or by chapter while the volume is still coming. Missing volumes show up as gaps you can fill with one search.',
    tracks: 'Volumes and chapters',
    formats: ['CBZ', 'CBR'],
    metadata: ['AniList', 'MangaDex', 'MyAnimeList'],
    sources: 'Torrents first, Suwayomi when they run dry',
    file: 'Manga/Vinland Saga/Vinland Saga v28.cbz',
    cards: [
      { title: 'Vinland Saga', cover: COVERS.vinland, state: 'complete', line: 'Complete' },
      {
        title: 'Chainsaw Man',
        cover: COVERS.chainsaw,
        state: 'downloading',
        line: 'Downloading · 64%',
      },
      {
        title: 'Witch Hat Atelier',
        cover: COVERS.witchhat,
        state: 'missing',
        line: '1 missing · 92%',
        fresh: 'Vol 13',
      },
    ],
  },
  {
    key: 'novel',
    tab: 'Light novels',
    headline: 'Light novels as books, not as manga.',
    body: 'Volumes come with their own metadata and their own naming, and open in the ebook reader with your type and spacing settings.',
    tracks: 'Volumes',
    formats: ['EPUB'],
    metadata: ['AniList', 'NovelUpdates'],
    sources: 'Your indexers, through your download client',
    file: 'Light Novels/Re Zero/Re Zero Vol 36.epub',
    cards: [
      {
        title: 'Re:Zero',
        cover: COVERS.rezero,
        state: 'missing',
        line: '2 missing · 94%',
        fresh: 'Vol 36',
      },
      { title: 'Spice & Wolf', cover: COVERS.spice, state: 'complete', line: 'Complete' },
    ],
  },
  {
    key: 'comic',
    tab: 'Comics',
    headline: 'Issues, numbered the way the publisher does.',
    body: 'Comics are tracked by issue with ComicVine data, so a run of 75 issues reads as 75 issues and the next one is on the calendar.',
    tracks: 'Issues',
    formats: ['CBZ', 'CBR'],
    metadata: ['ComicVine'],
    sources: 'Torrents first, Suwayomi when they run dry',
    file: 'Comics/Monstress/Monstress Issue 57.cbz',
    cards: [
      {
        title: 'Monstress',
        cover: COVERS.monstress,
        state: 'missing',
        line: '1 missing · 98%',
        fresh: 'Issue 57',
      },
      { title: 'Saga', cover: COVERS.saga, state: 'complete', line: 'Complete' },
      { title: 'The Sandman', cover: COVERS.sandman, state: 'complete', line: 'Complete' },
    ],
  },
  {
    key: 'ebook',
    tab: 'Ebooks',
    headline: 'Single books and the series they belong to.',
    body: 'Standalone novels sit next to book series, grouped in reading order.',
    tracks: 'Books and book series',
    formats: ['EPUB', 'MOBI', 'AZW3', 'PDF'],
    metadata: ['Open Library', 'Google Books'],
    sources: 'Your indexers, through your download client',
    file: 'Ebooks/Susanna Clarke/Piranesi.epub',
    cards: [
      { title: 'Piranesi', cover: COVERS.piranesi, state: 'complete', line: 'On disk' },
      { title: 'Mistborn', cover: COVERS.mistborn, state: 'missing', line: '1 missing · 86%' },
      { title: 'Babel', cover: COVERS.babel, state: 'downloading', line: 'Downloading · 41%' },
    ],
  },
  {
    key: 'audio',
    tab: 'Audiobooks',
    headline: 'Runtime, narrator and chapters.',
    body: 'Audiobooks carry their runtime from Audible data through Audnex, with iTunes for title search. Chapters embedded in an M4B file show up in the player without extra setup.',
    tracks: 'Books, runtime and chapters',
    formats: ['M4B'],
    metadata: ['Audnex', 'iTunes'],
    sources: 'Your indexers, through your download client',
    file: 'Audiobooks/Andy Weir/Project Hail Mary.m4b',
    cards: [
      { title: 'Project Hail Mary', cover: COVERS.hailmary, state: 'complete', line: '16h 10m' },
      {
        title: 'The Three-Body Problem',
        cover: COVERS.threebody,
        state: 'complete',
        line: '13h 32m',
      },
    ],
  },
];

export const THEMES = [
  { cls: 'theme-violet', name: 'Tsundoku', note: 'Violet', mode: null },
  { cls: 'theme-amber', name: 'Kohaku', note: 'Amber', mode: null },
  { cls: 'theme-rose', name: 'Sakura', note: 'Rose', mode: null },
  { cls: 'theme-teal', name: 'Asagi', note: 'Teal', mode: null },
  { cls: 'theme-sky', name: 'Sora', note: 'Sky', mode: null },
  { cls: 'theme-lime', name: 'Moegi', note: 'Lime', mode: null },
  { cls: 'theme-mono', name: 'Shiro', note: 'Dark only', mode: 'dark' },
  { cls: 'theme-ink', name: 'Sumi', note: 'Light only', mode: 'light' },
] as const;

export type ThemeCls = (typeof THEMES)[number]['cls'];
export type Mode = 'dark' | 'light';

export const FAQ = [
  {
    q: 'Do the mobile apps need a server?',
    a: 'Yes. The iPhone, iPad and Android apps are clients for a bookkeeprr server that you run, at home or on a VPS. They do not work on their own. Install bookkeeprr first, open Account in the web app and scan the QR code it shows to sign the app in.',
  },
  {
    q: 'Does bookkeeprr download content for me?',
    a: 'It automates the indexers and download client you already use. It ships no content, has no built-in sources and does not host anything. What it finds depends entirely on what you connect.',
  },
  {
    q: 'Which download clients work?',
    a: 'qBittorrent and rTorrent for torrents. For manga and comics you can add Suwayomi as a second source: bookkeeprr tries torrents first and asks Suwayomi for chapters when nothing turns up.',
  },
  {
    q: 'Can my household share one server?',
    a: 'Yes. Accounts are either Admin or Member, and every person keeps their own reading progress. Sign in with email and password plus two-factor, through OpenID Connect, or behind a reverse proxy with forward-auth.',
  },
  {
    q: 'Does it work with my existing Readarr tools?',
    a: 'bookkeeprr exposes a Readarr-compatible API, so tools that already talk to Readarr can talk to it. There is also a documented REST API with an OpenAPI description.',
  },
  {
    q: 'Is it free? Any telemetry?',
    a: 'It is MIT licensed and free. There is no telemetry: the only outbound traffic is the API calls you configure, such as metadata lookups and your indexers.',
  },
  {
    q: 'How do I update?',
    a: "bookkeeprr checks for new releases every day and tells you in the app: an update badge on the version, and a What's new dialog once you have upgraded. It can also tell you through Discord or Apprise. The Updates page shows the exact command for your setup, Docker Compose or Kubernetes. Pull the new image and restart; the database migrates itself. Prefer hands-off? A container updater such as Watchtower works with the :latest tag.",
  },
];

export const composeFor = (version: string) => `services:
  bookkeeprr:
    image: ghcr.io/paulcsiki/bookkeeprr:${version.replace(/^v/, '')}
    container_name: bookkeeprr
    restart: unless-stopped
    ports:
      - '3000:3000'
    environment:
      TZ: Europe/Stockholm
    volumes:
      - ./config:/config # database + logs
      - /srv/media:/media # your library root
    healthcheck:
      test: ['CMD', 'wget', '-qO-', 'http://localhost:3000/api/health']
      interval: 30s`;

/** Library shown inside the device stage. */
export const STAGE_LIB = [
  {
    title: 'Vinland Saga',
    cover: COVERS.vinland,
    type: 'manga' as ContentType,
    state: 'complete' as DotState,
    line: 'Complete',
  },
  {
    title: 'Monstress',
    cover: COVERS.monstress,
    type: 'comic' as ContentType,
    state: 'missing' as DotState,
    line: '1 missing · 98%',
    fresh: true,
  },
  {
    title: 'Piranesi',
    cover: COVERS.piranesi,
    type: 'ebook' as ContentType,
    state: 'complete' as DotState,
    line: 'On disk',
  },
  {
    title: 'Chainsaw Man',
    cover: COVERS.chainsaw,
    type: 'manga' as ContentType,
    state: 'downloading' as DotState,
    line: 'Downloading · 64%',
  },
  {
    title: 'Project Hail Mary',
    cover: COVERS.hailmary,
    type: 'audio' as ContentType,
    state: 'complete' as DotState,
    line: 'On disk',
  },
  {
    title: 'Spice & Wolf',
    cover: COVERS.spice,
    type: 'novel' as ContentType,
    state: 'complete' as DotState,
    line: 'Complete',
  },
  {
    title: 'Saga',
    cover: COVERS.saga,
    type: 'comic' as ContentType,
    state: 'complete' as DotState,
    line: 'Complete',
  },
  {
    title: 'Dune',
    cover: COVERS.dune,
    type: 'ebook' as ContentType,
    state: 'complete' as DotState,
    line: 'On disk',
  },
  {
    title: 'Witch Hat Atelier',
    cover: COVERS.witchhat,
    type: 'manga' as ContentType,
    state: 'missing' as DotState,
    line: '1 missing · 92%',
  },
  {
    title: 'Kafka on the Shore',
    cover: COVERS.kafka,
    type: 'ebook' as ContentType,
    state: 'complete' as DotState,
    line: 'On disk',
  },
  {
    title: 'Re:Zero',
    cover: COVERS.rezero,
    type: 'novel' as ContentType,
    state: 'missing' as DotState,
    line: '2 missing · 94%',
  },
  {
    title: 'The Three-Body Problem',
    cover: COVERS.threebody,
    type: 'audio' as ContentType,
    state: 'complete' as DotState,
    line: 'On disk',
  },
  {
    title: 'The Sandman',
    cover: COVERS.sandman,
    type: 'comic' as ContentType,
    state: 'complete' as DotState,
    line: 'Complete',
  },
  {
    title: 'Jujutsu Kaisen',
    cover: COVERS.jjk,
    type: 'manga' as ContentType,
    state: 'complete' as DotState,
    line: 'Complete',
  },
  {
    title: 'Babel',
    cover: COVERS.babel,
    type: 'ebook' as ContentType,
    state: 'downloading' as DotState,
    line: 'Downloading · 41%',
  },
  {
    title: 'Spy x Family',
    cover: COVERS.spyfam,
    type: 'manga' as ContentType,
    state: 'complete' as DotState,
    line: 'Complete',
  },
];
