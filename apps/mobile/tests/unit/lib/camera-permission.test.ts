// PermissionsAndroid is a real RN API, not a UI component - see the same
// disable in src/lib/camera-permission.ts for the full explanation.
// eslint-disable-next-line react-native/split-platform-components
import { PermissionsAndroid, Platform } from 'react-native';
import { requestCameraPermission } from '@/lib/camera-permission';

describe('requestCameraPermission', () => {
  const origOS = Platform.OS;

  afterEach(() => {
    (Platform as { OS: string }).OS = origOS;
    jest.restoreAllMocks();
  });

  it('is a no-op on iOS: the native camera view prompts by itself', async () => {
    (Platform as { OS: string }).OS = 'ios';
    const request = jest.spyOn(PermissionsAndroid, 'request');
    await expect(requestCameraPermission()).resolves.toBe('granted');
    expect(request).not.toHaveBeenCalled();
  });

  it('maps an Android grant', async () => {
    (Platform as { OS: string }).OS = 'android';
    const request = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
    await expect(requestCameraPermission()).resolves.toBe('granted');
    expect(request).toHaveBeenCalledWith('android.permission.CAMERA');
  });

  it('maps an Android denial', async () => {
    (Platform as { OS: string }).OS = 'android';
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    await expect(requestCameraPermission()).resolves.toBe('denied');
  });

  it('maps "never ask again" to blocked', async () => {
    (Platform as { OS: string }).OS = 'android';
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
    await expect(requestCameraPermission()).resolves.toBe('blocked');
  });

  it('treats a thrown request as denied rather than crashing the screen', async () => {
    (Platform as { OS: string }).OS = 'android';
    jest.spyOn(PermissionsAndroid, 'request').mockRejectedValue(new Error('boom'));
    await expect(requestCameraPermission()).resolves.toBe('denied');
  });
});
