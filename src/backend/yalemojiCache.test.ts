import {
  clearYalemojiCache,
  markYalemojiVisit,
  MyYalemojiResponse,
  REFRESH_DELAY_MS,
  RETURN_KEY,
  setYalemojiFetcherForTests,
  STORAGE_KEY,
  subscribeYalemoji,
  YalemojiAvatar,
} from './yalemojiCache';

jest.mock('firebase/functions', () => ({
  getFunctions: jest.fn(),
  httpsCallable: jest.fn(),
}));

const avatar = (version: number): YalemojiAvatar => ({
  version,
  png_url: `https://cdn.example/${version}/avatar.png`,
  svg_url: `https://cdn.example/${version}/avatar.svg`,
  background_url: `https://cdn.example/${version}/background.svg`,
});

const flush = () => new Promise((resolve) => jest.requireActual('timers').setImmediate(resolve));

let fetcher: jest.Mock<Promise<MyYalemojiResponse>, []>;
const answer = (uid: string, yalemoji: YalemojiAvatar | null) =>
  fetcher.mockResolvedValue({ uid, netid: 'jd123', yalemoji });

const unsubscribers: Array<() => void> = [];
function subscribe(uid: string) {
  const seen: Array<YalemojiAvatar | null> = [];
  unsubscribers.push(subscribeYalemoji(uid, (a) => seen.push(a)));
  return seen;
}

beforeEach(() => {
  jest.useFakeTimers();
  clearYalemojiCache();
  window.localStorage.clear();
  window.sessionStorage.clear();
  fetcher = jest.fn();
  setYalemojiFetcherForTests(fetcher);
});

afterEach(() => {
  unsubscribers.splice(0).forEach((unsubscribe) => unsubscribe());
  setYalemojiFetcherForTests(null);
  jest.useRealTimers();
});

it('fetches right away when nothing is cached, and stores the result by account', async () => {
  answer('u1', avatar(3));
  const seen = subscribe('u1');
  expect(seen).toEqual([null]);
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(seen).toEqual([null, avatar(3)]);
  expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!)).toEqual({
    uid: 'u1',
    avatar: avatar(3),
  });
});

it('shows a cached avatar immediately, then refreshes it in the background after five seconds', async () => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ uid: 'u1', avatar: avatar(2) }));
  answer('u1', avatar(3));
  const seen = subscribe('u1');
  expect(seen).toEqual([avatar(2)]);
  await flush();
  expect(fetcher).not.toHaveBeenCalled();
  jest.advanceTimersByTime(REFRESH_DELAY_MS);
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(seen).toEqual([avatar(2), avatar(3)]);
});

it('shares one request between components and updates every subscriber', async () => {
  answer('u1', avatar(3));
  const first = subscribe('u1');
  const second = subscribe('u1');
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(first.at(-1)).toEqual(avatar(3));
  expect(second.at(-1)).toEqual(avatar(3));
});

it("keeps the last valid avatar when a lookup fails", async () => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ uid: 'u1', avatar: avatar(2) }));
  fetcher.mockRejectedValue(new Error('unavailable'));
  const seen = subscribe('u1');
  jest.advanceTimersByTime(REFRESH_DELAY_MS);
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(seen).toEqual([avatar(2)]);
});

it('ignores an answer about a different account, and invalid avatars', async () => {
  answer('someone-else', avatar(9));
  const seen = subscribe('u1');
  await flush();
  expect(seen).toEqual([null]);

  clearYalemojiCache();
  fetcher.mockResolvedValue({
    uid: 'u2',
    netid: 'x',
    yalemoji: { ...avatar(1), png_url: 'javascript:alert(1)' },
  });
  const seen2 = subscribe('u2');
  await flush();
  expect(seen2).toEqual([null]);
});

it("never shows another account's cached avatar after switching accounts", async () => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ uid: 'u1', avatar: avatar(2) }));
  answer('u2', null);
  const seen = subscribe('u2');
  expect(seen[0]).toBeNull();
  await flush();
  expect(seen).toEqual([null, null]);
});

it('clears memory and storage on logout, so the next sign-in starts fresh', async () => {
  answer('u1', avatar(3));
  subscribe('u1');
  await flush();
  markYalemojiVisit();
  clearYalemojiCache();
  expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  expect(window.sessionStorage.getItem(RETURN_KEY)).toBeNull();

  answer('u2', null);
  const seen = subscribe('u2');
  expect(seen).toEqual([null]);
  await flush();
  expect(seen).toEqual([null, null]);
});

it('drops an answer that arrives after logout', async () => {
  let resolve!: (value: MyYalemojiResponse) => void;
  fetcher.mockReturnValue(new Promise((r) => (resolve = r)));
  const seen = subscribe('u1');
  clearYalemojiCache();
  resolve({ uid: 'u1', netid: 'jd123', yalemoji: avatar(3) });
  await flush();
  expect(seen).toEqual([null]);
  expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
});

it('refreshes when the person comes back from Yalemoji, without a reload', async () => {
  answer('u1', null);
  const seen = subscribe('u1');
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);

  // Focus without a Yalemoji visit doesn't refetch.
  window.dispatchEvent(new Event('focus'));
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(1);

  markYalemojiVisit();
  expect(window.sessionStorage.getItem(RETURN_KEY)).toBe('true');
  answer('u1', avatar(1));
  window.dispatchEvent(new Event('focus'));
  await flush();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(seen.at(-1)).toEqual(avatar(1));
  expect(window.sessionStorage.getItem(RETURN_KEY)).toBeNull();
});
