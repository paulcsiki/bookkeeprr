import { QueryClient } from '@tanstack/react-query';
import {
  forgetSeriesAdds,
  reconcileDiscoverAdds,
  setAddState,
  resetDiscoverAdds,
  useDiscoverAdds,
} from '@/state/discoverAddStore';
import { resetSessionState } from '@/state/sessionReset';

beforeEach(() => resetDiscoverAdds());

it('a session change (sign-in or sign-out) forgets every Discover add and clears the cache', () => {
  setAddState('manga:42', 'added', undefined, '7');
  setAddState('manga:43', 'error', 'nope');
  const qc = new QueryClient();
  qc.setQueryData(['library', {}], { rows: [] });
  resetSessionState(qc);
  expect(useDiscoverAdds.getState().states).toEqual({});
  expect(useDiscoverAdds.getState().errors).toEqual({});
  expect(qc.getQueryData(['library', {}])).toBeUndefined();
});

it('drops an added mark whose series is missing from a library fetch started after the add', () => {
  const before = Date.now() - 1000;
  setAddState('manga:42', 'added', undefined, '7');
  setAddState('manga:43', 'added', undefined, '8');
  reconcileDiscoverAdds(new Set(['8']), Date.now() + 1);
  expect(useDiscoverAdds.getState().states['manga:42']).toBeUndefined();
  expect(useDiscoverAdds.getState().states['manga:43']).toBe('added');
  // A fetch that started before the add can't vouch for it.
  setAddState('manga:44', 'added', undefined, '9');
  reconcileDiscoverAdds(new Set(), before);
  expect(useDiscoverAdds.getState().states['manga:44']).toBe('added');
});

it('forgets the marks of a deleted series', () => {
  setAddState('manga:42', 'added', undefined, '7');
  forgetSeriesAdds(7);
  expect(useDiscoverAdds.getState().states['manga:42']).toBeUndefined();
  expect(useDiscoverAdds.getState().seriesIds['manga:42']).toBeUndefined();
});
