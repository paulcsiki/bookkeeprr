import { moreGroups } from '@/features/series/sheets';

const noop = () => undefined;
const ids = (admin: boolean) =>
  moreGroups({
    single: false,
    admin,
    nothing: false,
    onDownload: noop,
    onSearch: noop,
    onMagnet: noop,
    onOrganize: noop,
    onRefresh: noop,
    onSettings: noop,
    onDelete: noop,
  })
    .flat()
    .map((i) => i.id);

describe('series More menu', () => {
  it('members get Search releases but no admin actions', () => {
    expect(ids(false)).toEqual(['download', 'search']);
  });
  it('admins also add downloads manually, organize, refresh, configure and delete', () => {
    expect(ids(true)).toEqual([
      'download',
      'search',
      'magnet',
      'organize',
      'refresh',
      'settings',
      'delete',
    ]);
  });
});

describe('Replay matcher', () => {
  const withReplay = (admin: boolean) =>
    moreGroups({
      single: false,
      admin,
      nothing: false,
      onDownload: noop,
      onSearch: noop,
      onMagnet: noop,
      onOrganize: noop,
      onRefresh: noop,
      onSettings: noop,
      onDelete: noop,
      onReplay: noop,
    })
      .flat()
      .map((i) => i.id);

  it('admins can replay the matcher for this series; members cannot', () => {
    expect(withReplay(true)).toContain('replay');
    expect(withReplay(false)).not.toContain('replay');
  });
});
