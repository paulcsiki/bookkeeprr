/**
 * Helpers for the mobile pairing QR code. The timing and encoding rules live
 * in @bookkeeprr/logic so the web dialog and the mobile screen share them.
 */

export {
  PAIR_CODE_TTL_MS,
  REFRESH_THRESHOLD_MS,
  shouldRefresh,
  formatCountdown,
  formatCountdownLong,
  normalizeServerUrl,
  buildPairLink,
} from '@bookkeeprr/logic';
