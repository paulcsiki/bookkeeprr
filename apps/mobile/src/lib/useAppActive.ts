import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** True while the app is in the foreground (not backgrounded or inactive). */
export function useAppActive(): boolean {
  const [active, setActive] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}
