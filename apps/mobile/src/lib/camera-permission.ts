// This file is intentionally a single cross-platform helper rather than an
// `.ios.ts` / `.android.ts` split, per the interface this module is meant to
// expose: one `requestCameraPermission()` that branches on `Platform.OS`
// internally. `PermissionsAndroid` is a real RN API (not a UI component to
// split by platform), so the eslint-plugin-react-native rule below is a false
// positive here - it only checks for "Android"/"IOS" substrings in names
// imported from `react-native`.
// eslint-disable-next-line react-native/split-platform-components
import { PermissionsAndroid, Platform } from 'react-native';

export type CameraPermission = 'granted' | 'denied' | 'blocked';

/**
 * Request camera access before rendering the scanner.
 *
 * react-native-camera-kit v18 ships no permissions API on purpose: the Android
 * ref method throws "Not implemented" and the iOS one only reports status. On
 * iOS the native CameraView calls AVCaptureDevice.requestAccess itself when the
 * status is notDetermined, so rendering <Camera> raises the system prompt and
 * there is nothing to do here. Android needs the runtime request.
 */
export async function requestCameraPermission(): Promise<CameraPermission> {
  if (Platform.OS !== 'android') return 'granted';
  try {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
    if (result === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
    if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'blocked';
    return 'denied';
  } catch {
    // A throwing permission bridge must not brick the screen; the caller
    // renders the same recovery UI it shows for a plain denial.
    return 'denied';
  }
}
