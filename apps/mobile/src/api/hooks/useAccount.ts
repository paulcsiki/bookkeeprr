import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { knownDeviceStore } from '@/auth/known-device-store';
import { forgetSessionExpiry } from '@/auth/sign-out-reason';
import { createApiClient, ApiError } from '@/api/client';
import { AccountResponse, ChangePasswordReply, ProfilePatchResponse } from '@/api/schemas';
import { clearQueue } from '@/features/reader/lib/offline-queue';
import { refreshProfile } from '@/state/refreshProfile';
import { toast } from '@/state/toastStore';
import { reRegisterPushNow } from '@/push/PushService';
import { currentAccountDownloads, removeAccountDownloads } from '@/state/readerDownloadsStore';
import type { AvatarFile } from '@/lib/pickAvatarImage';

export const ACCOUNT_KEY = ['account'] as const;

/**
 * The server's wording for a rejected account request: 400, 403 (wrong
 * password), 409 (the only admin) and 429 (locked out) carry a message written
 * for people; anything else keeps `fallback`.
 */
export function accountErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && [400, 403, 409, 429].includes(err.status)) {
    const body = err.body as { message?: unknown; error?: unknown } | null;
    if (body && typeof body.message === 'string' && body.message !== '') return body.message;
    if (body && typeof body.error === 'string' && body.error !== '') return body.error;
  }
  if (err instanceof ApiError && err.status === 0) return 'The server did not answer. Try again.';
  return fallback;
}

/** The signed-in user's account (sign-in source, 2FA state, sole-admin flag). */
export function useAccount() {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: ACCOUNT_KEY,
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return AccountResponse.parse(await client.get('/api/auth/me')).user;
    },
    staleTime: 60_000,
  });
}

/** Save display name and (legacy sign-in names only) email. */
export function useUpdateProfile() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { displayName: string; email?: string }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return ProfilePatchResponse.parse(await client.patch('/api/auth/me/profile', body));
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ACCOUNT_KEY });
      void qc.invalidateQueries({ queryKey: ['me'] });
      // Keep the cached greeting (name, avatar) in step; best effort.
      if (state.status === 'authenticated') void refreshProfile(state.creds).catch(() => undefined);
    },
  });
}

/** The server's reply to an avatar upload. */
type AvatarUploadReply = { avatarUrl: string };

/**
 * After the photo changed: refetch everything that shows it (the server's
 * avatar URLs carry a version that changes with the photo, so lists load the
 * new one) and re-cache the greeting avatar, which is filed by that version.
 */
function useAvatarChanged() {
  const { state } = useAuth();
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ACCOUNT_KEY });
    void qc.invalidateQueries({ queryKey: ['me'] });
    void qc.invalidateQueries({ queryKey: ['users'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    if (state.status === 'authenticated') {
      void refreshProfile(state.creds).catch(() => undefined);
    }
  };
}

/**
 * The server's wording for a rejected avatar upload: 413 (too big) and 415
 * (not PNG, JPEG or WebP) come back as plain sentences, the rest as `fallback`.
 */
export function avatarErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 413)
    return 'That photo is too big. Pick one under 1 MB.';
  if (err instanceof ApiError && err.status === 415) return 'Pick a JPEG, PNG or WebP photo.';
  return accountErrorMessage(err, fallback);
}

/** Upload a new profile photo (multipart POST /api/auth/me/avatar, field `avatar`). */
export function useUploadAvatar() {
  const { state, signOut } = useAuth();
  const changed = useAvatarChanged();
  return useMutation({
    mutationFn: async (file: AvatarFile) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      const form = new FormData();
      // React Native's FormData takes a { uri, name, type } file part.
      form.append('avatar', { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
      return client.post<AvatarUploadReply>('/api/auth/me/avatar', form);
    },
    onSuccess: changed,
  });
}

/** Remove the profile photo (DELETE /api/auth/me/avatar); Gravatar or initials show again. */
export function useRemoveAvatar() {
  const { state, signOut } = useAuth();
  const changed = useAvatarChanged();
  return useMutation({
    mutationFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      await client.delete('/api/auth/me/avatar');
    },
    onSuccess: changed,
  });
}

/**
 * Change this account's password (POST /api/auth/change-password with the
 * Bearer token). The server signs every other device out and keeps this phone;
 * a fresh known-device token it returns replaces the stored one.
 */
export function useChangePassword() {
  const { state, signOut } = useAuth();
  return useMutation({
    mutationFn: async (body: { currentPassword: string; newPassword: string }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const creds = state.creds;
      const client = createApiClient(creds, { onAuthFail: () => signOut() });
      const reply = ChangePasswordReply.parse(await client.post('/api/auth/change-password', body));
      if (reply.knownDeviceToken) {
        await knownDeviceStore.save(creds.serverUrl, reply.knownDeviceToken).catch(() => undefined);
      }
      // The server removed every push row of the account, this phone's too.
      void reRegisterPushNow(); // not awaited: the change is done
      return reply;
    },
  });
}

/** Delete this account (DELETE /api/auth/me), then sign this phone out. */
export function useDeleteAccount() {
  const { state, signOut } = useAuth();
  return useMutation({
    mutationFn: async ({
      removeDownloads = false,
      ...body
    }: {
      currentPassword: string;
      /** Also delete this account's downloads from the phone (R9-6). */
      removeDownloads?: boolean;
    }) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const creds = state.creds;
      const client = createApiClient(creds, { onAuthFail: () => signOut() });
      // Which folders are this account's is settled before the server call:
      // a 401 elsewhere may sign out (and forget the account) meanwhile (R10-4).
      const downloads = removeDownloads ? await currentAccountDownloads() : null;
      await client.delete('/api/auth/me', body);
      // A deleted account never comes back for its downloads (ids are not
      // reused): remove them when the user said so.
      let removalFailed = false;
      if (downloads) {
        await removeAccountDownloads(downloads).catch(() => {
          removalFailed = true;
        });
      }
      await clearQueue(
        {
          serverUrl: creds.serverUrl,
          userId: creds.userId ?? null,
          ...(creds.serverId ? { serverId: creds.serverId } : {}),
        },
        { untagged: true },
      ).catch(() => undefined);
      forgetSessionExpiry();
      // The server already revoked this phone: no logout call.
      await signOut({ serverRevoked: true });
      if (removalFailed) {
        toast({ message: 'Some downloads could not be removed from this device', tone: 'err' });
      }
    },
  });
}
