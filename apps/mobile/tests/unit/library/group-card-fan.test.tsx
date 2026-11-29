// The folder tile fans up to three member covers and only shows the EMPTY
// fallback when the group holds no series (any content type).
import { render, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { GroupCard, type FanCover } from '@/features/library/GroupTile';
import type { GroupNode } from '@/features/library/groups/lib';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv.example.com',
      token: 'tok',
      refreshToken: 'ref',
      expiresAt: '2027-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const group = {
  id: 1,
  name: 'Books',
  parentId: null,
  path: 'Books',
  seriesCount: 1,
  subgroupCount: 0,
} as GroupNode;

const cover = (id: number, contentType: FanCover['contentType']): FanCover => ({
  id,
  title: `T${id}`,
  coverUrl: `/api/img?u=https%3A%2F%2Fexample.com%2F${id}.jpg`,
  contentType,
});

function wrap(fan: FanCover[]) {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <GroupCard group={group} fan={fan} subline="1 series" onPress={() => {}} />
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('GroupCard fan', () => {
  it('renders an audiobook member cover and no EMPTY fallback', async () => {
    const { toJSON } = await wrap([cover(53, 'audio')]);
    await waitFor(() => expect(JSON.stringify(toJSON())).toContain('srv.example.com'));
    const tree = JSON.stringify(toJSON());
    expect(tree).toContain('53.jpg');
    expect(tree).not.toContain('EMPTY');
  });

  it('shows at most three covers', async () => {
    const { toJSON } = await wrap([
      cover(1, 'manga'),
      cover(2, 'comic'),
      cover(3, 'ebook'),
      cover(4, 'novel'),
    ]);
    await waitFor(() => expect(JSON.stringify(toJSON())).toContain('srv.example.com'));
    const tree = JSON.stringify(toJSON());
    expect(tree).toContain('1.jpg');
    expect(tree).toContain('3.jpg');
    expect(tree).not.toContain('4.jpg');
  });

  it('shows the EMPTY fallback only when there are no covers', async () => {
    const { toJSON } = await wrap([]);
    expect(JSON.stringify(toJSON())).toContain('EMPTY');
  });
});
