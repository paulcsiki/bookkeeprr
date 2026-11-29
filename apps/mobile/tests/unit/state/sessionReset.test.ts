import { QueryClient } from '@tanstack/react-query';
import { useLinksBannerDismissed } from '@/features/suwayomi/linksBanner';
import { resetSessionState } from '@/state/sessionReset';

// A dismissed "Suwayomi links need review" banner belongs to one account:
// the next sign-in (maybe another server or user) starts with it back.
it('a sign-in or sign-out brings the dismissed Suwayomi links banner back', () => {
  useLinksBannerDismissed.getState().dismiss();
  expect(useLinksBannerDismissed.getState().dismissed).toBe(true);
  resetSessionState(new QueryClient());
  expect(useLinksBannerDismissed.getState().dismissed).toBe(false);
});
