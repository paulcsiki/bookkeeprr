import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/** The dismissed failure banner's count (per account; cleared on sign-out). */
export const FAIL_BANNER_DISMISS_KEY = 'bookkeeprr.activity.failBannerDismissed';
const BANNER_KEY = FAIL_BANNER_DISMISS_KEY;

/** The blocked banner stays dismissed until the number of failures changes. */
export function useBannerDismissal(total: number): [boolean, () => void] {
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(BANNER_KEY)
      .then((v) => {
        if (alive && v !== null) setDismissedAt(Number(v));
      })
      .catch(() => {
        /* storage unavailable: show the banner */
      });
    return () => {
      alive = false;
    };
  }, []);
  const dismiss = () => {
    setDismissedAt(total);
    AsyncStorage.setItem(BANNER_KEY, String(total)).catch(() => {
      /* dismissed for this view only */
    });
  };
  return [dismissedAt === total, dismiss];
}
