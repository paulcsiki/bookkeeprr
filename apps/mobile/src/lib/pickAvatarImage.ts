import { launchImageLibrary } from 'react-native-image-picker';

/** A picked photo ready to upload: a local `file://` (or Android `content://`) uri. */
export type AvatarFile = { uri: string; name: string; type: string };

/** Largest avatar the server accepts (1 MiB, POST /api/auth/me/avatar). */
export const MAX_AVATAR_BYTES = 1024 * 1024;

/** Image types the server accepts (it sniffs the bytes too). */
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type PickAvatarResult =
  { kind: 'picked'; file: AvatarFile } | { kind: 'cancelled' } | { kind: 'error'; message: string };

function extFor(type: string): string {
  return type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
}

/**
 * Let the user pick a photo from their library (iOS PHPicker / Android system
 * photo picker, neither needs a runtime permission). The picker scales it
 * down to 512 px and re-encodes it, and iOS hands HEIC photos over as JPEG,
 * so the result fits the server's 1 MiB PNG / JPEG / WebP limit.
 */
export async function pickAvatarImage(): Promise<PickAvatarResult> {
  try {
    const res = await launchImageLibrary({
      mediaType: 'photo',
      selectionLimit: 1,
      maxWidth: 512,
      maxHeight: 512,
      quality: 0.8,
      includeBase64: false,
      assetRepresentationMode: 'compatible',
      restrictMimeTypes: [...ACCEPTED],
    });
    if (res.didCancel) return { kind: 'cancelled' };
    if (res.errorCode) {
      return {
        kind: 'error',
        message:
          res.errorCode === 'permission'
            ? 'Allow access to your photos in Settings to pick one.'
            : "Couldn't open your photos.",
      };
    }
    const asset = res.assets?.[0];
    if (!asset?.uri) return { kind: 'cancelled' };
    // The iOS picker reports re-encoded photos as the non-standard `image/jpg`.
    const raw = (asset.type ?? 'image/jpeg').toLowerCase();
    const type = raw === 'image/jpg' ? 'image/jpeg' : raw;
    if (!(ACCEPTED as readonly string[]).includes(type)) {
      return { kind: 'error', message: 'Pick a JPEG, PNG or WebP photo.' };
    }
    if (asset.fileSize != null && asset.fileSize > MAX_AVATAR_BYTES) {
      return { kind: 'error', message: 'That photo is too big. Pick one under 1 MB.' };
    }
    return {
      kind: 'picked',
      file: { uri: asset.uri, name: asset.fileName ?? `avatar.${extFor(type)}`, type },
    };
  } catch {
    return { kind: 'error', message: "Couldn't open your photos." };
  }
}
