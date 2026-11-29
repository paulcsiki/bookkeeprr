/**
 * The newest mobile app build that is live in BOTH stores, and where to get
 * it. Bump `version` as the last step of a mobile release, after both stores
 * have approved the build: a server only ever advertises a build that was
 * live when the server was built (a missing prompt is fine, a false one is not).
 */
export const LATEST_MOBILE_APP = {
  version: '1.0',
  appStoreUrl: 'https://apps.apple.com/ie/app/bookkeeprr/id6773873313',
  playStoreUrl: 'https://play.google.com/store/apps/details?id=com.bookkeeprr.app',
} as const;
