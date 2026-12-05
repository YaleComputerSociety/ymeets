// Client-side cache for the signed-in person's Yalemoji.
//
// Follows Yalies' reference cache (apps/web/src/hooks/yalemojiCache.ts, branch
// yav/glance-moji): one in-memory entry per account shared by every subscriber,
// persisted to localStorage, refreshed in the background, and refreshed again
// when the person comes back from editing on Yalemoji. ymeets signs in with
// Google, so entries are keyed by Firebase uid; the backend resolves the NetID.

import { getFunctions, httpsCallable } from 'firebase/functions';

export type YalemojiAvatar = {
  version: number;
  png_url: string;
  svg_url: string;
  background_url: string;
};

/** What the `getMyYalemoji` function answers. */
export type MyYalemojiResponse = {
  uid: string;
  netid: string | null;
  yalemoji: YalemojiAvatar | null;
};

export const STORAGE_KEY = 'ymeets-yalemoji';
export const RETURN_KEY = 'ymeets-yalemoji-return';
export const REFRESH_DELAY_MS = 5000;

type Listener = (avatar: YalemojiAvatar | null) => void;
type Entry = {
  avatar: YalemojiAvatar | null;
  listeners: Set<Listener>;
  inflight?: Promise<void>;
  cancelDelay?: () => void;
};
type Fetcher = () => Promise<MyYalemojiResponse>;

const defaultFetcher: Fetcher = async () => {
  const call = httpsCallable<void, MyYalemojiResponse>(
    getFunctions(),
    'getMyYalemoji'
  );
  return (await call()).data;
};

let fetchMyYalemoji: Fetcher = defaultFetcher;

// Lives for the document, so route changes and several components share both
// the avatar and the initial refresh.
const entries = new Map<string, Entry>();
let returningFromYalemoji = false;
let listeningForReturn = false;

function isAssetUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidAvatar(value: unknown): value is YalemojiAvatar {
  if (!value || typeof value !== 'object') return false;
  const avatar = value as Partial<YalemojiAvatar>;
  return (
    typeof avatar.version === 'number' &&
    Number.isSafeInteger(avatar.version) &&
    avatar.version >= 1 &&
    isAssetUrl(avatar.png_url) &&
    isAssetUrl(avatar.svg_url) &&
    isAssetUrl(avatar.background_url)
  );
}

function readCachedAvatar(uid: string): YalemojiAvatar | null {
  try {
    const cached = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) || 'null'
    );
    // Another account's avatar never shows for this one.
    if (cached?.uid !== uid || !isValidAvatar(cached?.avatar)) return null;
    return cached.avatar;
  } catch {
    return null;
  }
}

function refresh(uid: string, entry: Entry): Promise<void> {
  entry.cancelDelay?.();
  if (entry.inflight) return entry.inflight;
  entry.inflight = (async () => {
    try {
      const result = await fetchMyYalemoji();
      // The answer must be about the account this entry belongs to, and the
      // entry must not have been cleared (logout) while it was in flight.
      if (!result || result.uid !== uid || entries.get(uid) !== entry) return;
      if (result.yalemoji !== null && !isValidAvatar(result.yalemoji)) return;
      entry.avatar = result.yalemoji;
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ uid, avatar: entry.avatar })
        );
      } catch {
        /* Keep the in-memory cache when storage is unavailable. */
      }
      entry.listeners.forEach((listener) => listener(entry.avatar));
    } catch {
      /* Keep the last avatar when the lookup is unavailable. */
    } finally {
      entry.inflight = undefined;
    }
  })();
  return entry.inflight;
}

function refreshOnReturn() {
  if (document.visibilityState === 'hidden') return;
  const active = Array.from(entries).filter(
    ([, entry]) => entry.listeners.size > 0
  );
  if (!active.length) return;
  try {
    returningFromYalemoji ||=
      window.sessionStorage.getItem(RETURN_KEY) === 'true';
  } catch {
    /* The in-memory flag still works without storage. */
  }
  if (!returningFromYalemoji) return;
  returningFromYalemoji = false;
  try {
    window.sessionStorage.removeItem(RETURN_KEY);
  } catch {
    /* Storage may be disabled. */
  }
  active.forEach(([uid, entry]) => void refresh(uid, entry));
}

/** Call when the person opens Yalemoji, so their avatar refreshes when they come back. */
export function markYalemojiVisit() {
  returningFromYalemoji = true;
  try {
    window.sessionStorage.setItem(RETURN_KEY, 'true');
  } catch {
    /* The in-memory flag covers new-tab visits. */
  }
}

/** Forget every cached avatar. Call on logout. */
export function clearYalemojiCache() {
  entries.forEach((entry) => entry.cancelDelay?.());
  entries.clear();
  returningFromYalemoji = false;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(RETURN_KEY);
  } catch {
    /* Storage may be disabled. */
  }
}

/**
 * Calls `listener` with the account's avatar now (cached, or null) and
 * whenever it changes. Returns the unsubscribe function.
 */
export function subscribeYalemoji(uid: string, listener: Listener): () => void {
  if (!listeningForReturn) {
    window.addEventListener('focus', refreshOnReturn);
    window.addEventListener('pageshow', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    listeningForReturn = true;
  }
  let entry = entries.get(uid);
  const isNew = !entry;
  if (!entry) {
    entry = { avatar: readCachedAvatar(uid), listeners: new Set() };
    entries.set(uid, entry);
  }
  const current = entry;
  current.listeners.add(listener);
  listener(current.avatar);
  refreshOnReturn();
  if (isNew && !current.inflight) {
    if (current.avatar) {
      // Show the cached avatar now; check for a newer one 5s after page load.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const schedule = () => {
        const navigation = performance.getEntriesByType?.('navigation')[0] as
          | PerformanceNavigationTiming
          | undefined;
        const elapsed = navigation?.loadEventEnd
          ? performance.now() - navigation.loadEventEnd
          : 0;
        timer = setTimeout(
          () => void refresh(uid, current),
          Math.max(0, REFRESH_DELAY_MS - elapsed)
        );
      };
      current.cancelDelay = () => {
        clearTimeout(timer);
        window.removeEventListener('load', schedule);
      };
      if (document.readyState === 'complete') schedule();
      else window.addEventListener('load', schedule, { once: true });
    } else {
      void refresh(uid, current);
    }
  }
  // Delayed refreshes survive unmounts during navigation.
  return () => {
    current.listeners.delete(listener);
  };
}

/** For tests: replace how the avatar is fetched (null restores the default). */
export function setYalemojiFetcherForTests(fetcher: Fetcher | null) {
  fetchMyYalemoji = fetcher ?? defaultFetcher;
}
