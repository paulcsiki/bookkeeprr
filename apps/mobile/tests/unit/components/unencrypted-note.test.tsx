import { render, screen } from '@testing-library/react-native';
import { UnencryptedNote } from '@/features/system/UnencryptedNote';
import { ThemeProvider } from '@/theme/ThemeProvider';

// MP3-2: after the https -> http fallback the note says https failed.
it('adds one line when https failed at this address', async () => {
  await render(
    <ThemeProvider>
      <UnencryptedNote httpsFailed />
    </ThemeProvider>,
  );
  expect(screen.getByText(/https didn't work at this address/)).toBeTruthy();
});

it('says nothing about https otherwise', async () => {
  await render(
    <ThemeProvider>
      <UnencryptedNote />
    </ThemeProvider>,
  );
  expect(screen.queryByText(/https didn't work/)).toBeNull();
  expect(screen.getByText(/This server uses http/)).toBeTruthy();
});
