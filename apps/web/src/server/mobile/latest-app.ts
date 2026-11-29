import { LATEST_MOBILE_APP } from '@bookkeeprr/logic';

/**
 * The newest mobile app version the server advertises. The shared constant is
 * bumped after both stores approve a build; `BOOKKEEPRR_MOBILE_LATEST_VERSION`
 * overrides it (e2e, operators). An empty override is ignored.
 */
export function getLatestMobileVersion(): string | null {
  const override = process.env.BOOKKEEPRR_MOBILE_LATEST_VERSION?.trim();
  if (override) return override;
  return LATEST_MOBILE_APP.version || null;
}
