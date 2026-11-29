import { StorageCard } from '@/features/downloads/parts';
import { isTabletDevice } from '@/responsive/deviceKind';
import { renderKit } from '../components/kit/helpers';

const summary = {
  usedBytes: 1000,
  byType: { manga: 0, comic: 0, novel: 0, ebook: 0, audio: 0 },
} as never;

describe('StorageCard device wording', () => {
  afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));

  it('says "free on iPhone" on an iPhone', async () => {
    const view = await renderKit(<StorageCard summary={summary} freeBytes={5000} />);
    expect(view.getByText(/free on iPhone$/)).toBeTruthy();
  });

  it('says iPad / tablet in a phone-class window on a tablet device', async () => {
    (isTabletDevice as jest.Mock).mockReturnValue(true);
    const ios = await renderKit(<StorageCard summary={summary} freeBytes={5000} />, 'ios');
    expect(ios.getByText(/free on iPad$/)).toBeTruthy();
    const android = await renderKit(<StorageCard summary={summary} freeBytes={5000} />, 'android');
    expect(android.getByText(/free on tablet$/)).toBeTruthy();
  });
});
