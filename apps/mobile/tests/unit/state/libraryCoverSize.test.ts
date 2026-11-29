import AsyncStorage from '@react-native-async-storage/async-storage';
import { COVER_SIZE_KEY, loadLibraryCoverSize, useLibraryFilter } from '@/state/libraryFilterStore';

describe('library cover size', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useLibraryFilter.setState({ coverSize: 'm' });
  });

  it('persists the chosen size and reloads it', async () => {
    useLibraryFilter.getState().setCoverSize('s');
    await new Promise((r) => setTimeout(r, 0));
    expect(await AsyncStorage.getItem(COVER_SIZE_KEY)).toBe('s');
    useLibraryFilter.setState({ coverSize: 'm' });
    await loadLibraryCoverSize();
    expect(useLibraryFilter.getState().coverSize).toBe('s');
  });

  it('ignores a bad stored value', async () => {
    await AsyncStorage.setItem(COVER_SIZE_KEY, 'xl');
    await loadLibraryCoverSize();
    expect(useLibraryFilter.getState().coverSize).toBe('m');
  });

  it('reset keeps the cover size; clearFilters clears arrivals', () => {
    const f = useLibraryFilter.getState();
    f.setCoverSize('l');
    f.setFresh('new');
    expect(useLibraryFilter.getState().facetCount()).toBe(1);
    useLibraryFilter.getState().clearFilters();
    expect(useLibraryFilter.getState().fresh).toBe('all');
    useLibraryFilter.getState().reset();
    expect(useLibraryFilter.getState().coverSize).toBe('l');
  });
});
