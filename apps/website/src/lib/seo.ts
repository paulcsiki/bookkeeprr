import type { Metadata } from 'next';

export const SITE_URL = 'https://www.bookkeeprr.com';
export const SITE_NAME = 'bookkeeprr';
export const SITE_TITLE = 'bookkeeprr - Manga, comics and books, watched for you.';
export const SITE_DESC =
  'Self-hosted manager and reader for manga, comics, light novels, ebooks and audiobooks. Watches releases via qBittorrent, rTorrent or Suwayomi on web and mobile.';

export const SITE_KEYWORDS = [
  'bookkeeprr',
  'self-hosted book manager',
  'self-hosted manga manager',
  'self-hosted audiobook manager',
  'manga',
  'comics',
  'light novels',
  'ebooks',
  'audiobooks',
  'epub reader',
  'cbz reader',
  'm4b audiobook player',
  'readarr alternative',
  'arr stack',
  'qbittorrent',
  'rtorrent',
  'suwayomi',
  'docker',
];

export const OG_IMAGE = {
  url: '/img/og-preview.png',
  type: 'image/png',
  width: 1200,
  height: 630,
  alt: SITE_TITLE,
} as const;

export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: `/${string}`;
}): Metadata {
  return {
    title,
    description,
    alternates: {
      canonical: path,
    },
    openGraph: {
      type: 'website',
      url: path,
      siteName: SITE_NAME,
      title,
      description,
      locale: 'en_US',
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [OG_IMAGE.url],
    },
  };
}
