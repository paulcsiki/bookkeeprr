import { launchImageLibrary } from 'react-native-image-picker';
import { pickAvatarImage } from '@/lib/pickAvatarImage';

const pick = launchImageLibrary as jest.Mock;

beforeEach(() => pick.mockReset());

it('asks for one photo, scaled down and HEIC-safe', async () => {
  pick.mockResolvedValueOnce({ didCancel: true });
  await pickAvatarImage();
  expect(pick).toHaveBeenCalledWith(
    expect.objectContaining({
      mediaType: 'photo',
      selectionLimit: 1,
      maxWidth: 512,
      maxHeight: 512,
      assetRepresentationMode: 'compatible',
    }),
  );
});

it('returns the picked file', async () => {
  pick.mockResolvedValueOnce({
    assets: [{ uri: 'file:///a.jpg', type: 'image/jpeg', fileName: 'a.jpg', fileSize: 10 }],
  });
  await expect(pickAvatarImage()).resolves.toEqual({
    kind: 'picked',
    file: { uri: 'file:///a.jpg', name: 'a.jpg', type: 'image/jpeg' },
  });
});

it("accepts the iOS picker's non-standard image/jpg as JPEG", async () => {
  // Seen on the iOS simulator (react-native-image-picker, PHPicker): a
  // re-encoded photo comes back as `image/jpg`.
  pick.mockResolvedValueOnce({
    assets: [
      { uri: 'file:///tmp/03A0.jpg', type: 'image/jpg', fileName: '03A0.jpg', fileSize: 11414 },
    ],
  });
  await expect(pickAvatarImage()).resolves.toEqual({
    kind: 'picked',
    file: { uri: 'file:///tmp/03A0.jpg', name: '03A0.jpg', type: 'image/jpeg' },
  });
});

it('names a file the picker left unnamed after its type', async () => {
  pick.mockResolvedValueOnce({ assets: [{ uri: 'content://x/1', type: 'image/webp' }] });
  const r = await pickAvatarImage();
  expect(r).toEqual({
    kind: 'picked',
    file: { uri: 'content://x/1', name: 'avatar.webp', type: 'image/webp' },
  });
});

it('treats a cancel or an empty pick as cancelled', async () => {
  pick.mockResolvedValueOnce({ didCancel: true });
  await expect(pickAvatarImage()).resolves.toEqual({ kind: 'cancelled' });
  pick.mockResolvedValueOnce({ assets: [] });
  await expect(pickAvatarImage()).resolves.toEqual({ kind: 'cancelled' });
});

it('refuses a type or size the server would reject', async () => {
  pick.mockResolvedValueOnce({ assets: [{ uri: 'file:///a.gif', type: 'image/gif' }] });
  await expect(pickAvatarImage()).resolves.toEqual({
    kind: 'error',
    message: 'Pick a JPEG, PNG or WebP photo.',
  });
  pick.mockResolvedValueOnce({
    assets: [{ uri: 'file:///a.jpg', type: 'image/jpeg', fileSize: 2 * 1024 * 1024 }],
  });
  await expect(pickAvatarImage()).resolves.toMatchObject({ kind: 'error' });
});

it('explains a permission refusal and survives a thrown picker', async () => {
  pick.mockResolvedValueOnce({ errorCode: 'permission' });
  await expect(pickAvatarImage()).resolves.toEqual({
    kind: 'error',
    message: 'Allow access to your photos in Settings to pick one.',
  });
  pick.mockRejectedValueOnce(new Error('boom'));
  await expect(pickAvatarImage()).resolves.toEqual({
    kind: 'error',
    message: "Couldn't open your photos.",
  });
});
