import { render, screen } from '@testing-library/react-native';
import TrustCert from '@/screens/onboarding/TrustCert';
import { ThemeProvider } from '@/theme/ThemeProvider';

// Certificate pinning isn't wired yet, so the screen must not show a made-up
// fingerprint or a Trust action that verifies nothing.
it('explains the self-signed limit honestly: no fingerprint, no Trust action', async () => {
  await render(
    <ThemeProvider>
      <TrustCert />
    </ThemeProvider>,
  );
  expect(screen.getByTestId('cert-explainer')).toHaveTextContent(
    /can't connect to servers with self-signed certificates yet/,
  );
  expect(screen.queryByTestId('cert-fingerprint')).toBeNull();
  expect(screen.queryByTestId('btn-trust')).toBeNull();
  expect(screen.getByTestId('btn-cancel')).toBeTruthy();
});
