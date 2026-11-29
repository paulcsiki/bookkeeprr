import { create } from 'zustand';
import type { HandshakeResponse } from '@/api/schemas';

interface OnboardingState {
  serverUrl: string;
  certFingerprint: string | null;
  /** The last successful handshake for `serverUrl` (sign-in modes, setup state). */
  handshake: HandshakeResponse | null;
  /** How the user got in, for the Connected screen copy. */
  via: 'qr' | 'password' | 'sso' | 'setup' | null;
  /** The account signed in with, when the app knows it (password / setup). */
  account: string | null;
  /**
   * A saved server the launch re-check refused (plain http outside the home
   * network). The address screen opens prefilled with it. Not cleared by
   * `reset`; cleared once the user connects somewhere or signs in.
   */
  refusedServerUrl: string | null;
  /** The http URL the address screen fell back to after https failed (MP3-2). */
  httpsFailedFor: string | null;
  /**
   * The server whose sign-in just reached the end of its lifetime (single
   * sign-on phones after 7 days): Welcome asks to scan a new code. Cleared on
   * the next sign-in.
   */
  sessionEndedFor: string | null;
  setServerUrl: (url: string) => void;
  setCertFingerprint: (fp: string | null) => void;
  setHandshake: (info: HandshakeResponse | null) => void;
  setSignedIn: (via: OnboardingState['via'], account: string | null) => void;
  setRefusedServerUrl: (url: string | null) => void;
  setHttpsFailedFor: (url: string | null) => void;
  setSessionEnded: (serverUrl: string | null) => void;
  reset: () => void;
}

export const useOnboarding = create<OnboardingState>((set) => ({
  serverUrl: '',
  certFingerprint: null,
  handshake: null,
  via: null,
  account: null,
  refusedServerUrl: null,
  httpsFailedFor: null,
  sessionEndedFor: null,
  setServerUrl: (serverUrl) => set({ serverUrl }),
  setCertFingerprint: (certFingerprint) => set({ certFingerprint }),
  setHandshake: (handshake) => set({ handshake }),
  setSignedIn: (via, account) => set({ via, account }),
  setRefusedServerUrl: (refusedServerUrl) => set({ refusedServerUrl }),
  setHttpsFailedFor: (httpsFailedFor) => set({ httpsFailedFor }),
  setSessionEnded: (sessionEndedFor) => set({ sessionEndedFor }),
  reset: () =>
    set({ serverUrl: '', certFingerprint: null, handshake: null, via: null, account: null }),
}));
