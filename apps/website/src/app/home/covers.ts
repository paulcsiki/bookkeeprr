/**
 * Local cover art for the home page demo. Files live in public/img/covers.
 * Intrinsic sizes are in COVER_SIZE so <img> tags can set explicit width/height.
 */
export const COVERS = {
  vinland: '/img/covers/vinland.webp',
  rezero: '/img/covers/rezero.webp',
  saga: '/img/covers/saga.webp',
  hailmary: '/img/covers/hailmary.webp',
  threebody: '/img/covers/threebody.webp',
  chainsaw: '/img/covers/chainsaw.webp',
  spice: '/img/covers/spice.webp',
  monstress: '/img/covers/monstress.webp',
  piranesi: '/img/covers/piranesi.webp',
  kafka: '/img/covers/kafka.webp',
  witchhat: '/img/covers/witchhat.webp',
  mistborn: '/img/covers/mistborn.webp',
  dune: '/img/covers/dune.webp',
  sandman: '/img/covers/sandman.webp',
  babel: '/img/covers/babel.webp',
  jjk: '/img/covers/jjk.webp',
  spyfam: '/img/covers/spyfam.webp',
  deathnote: '/img/covers/deathnote.webp',
} as const;

export type CoverKey = keyof typeof COVERS;

/** Intrinsic pixel size of each file, for explicit width/height attributes. */
export const COVER_SIZE: Record<CoverKey, { width: number; height: number }> = {
  vinland: { width: 240, height: 344 },
  rezero: { width: 240, height: 369 },
  saga: { width: 240, height: 388 },
  hailmary: { width: 240, height: 362 },
  threebody: { width: 240, height: 363 },
  chainsaw: { width: 240, height: 360 },
  spice: { width: 240, height: 361 },
  monstress: { width: 240, height: 370 },
  piranesi: { width: 240, height: 340 },
  kafka: { width: 240, height: 383 },
  witchhat: { width: 240, height: 345 },
  mistborn: { width: 121, height: 187 },
  dune: { width: 240, height: 320 },
  sandman: { width: 240, height: 371 },
  babel: { width: 240, height: 365 },
  jjk: { width: 240, height: 360 },
  spyfam: { width: 240, height: 360 },
  deathnote: { width: 240, height: 360 },
};
