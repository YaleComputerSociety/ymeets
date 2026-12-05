// Yalemoji (www.yalemoji.com), the y/cs avatar app.
//
// Modeled on Yalies' reference helper (apps/api/src/helpers/yalemojiAvatar.ts,
// branch yav/glance-moji). Only this module holds the API keys: the browser
// calls the authenticated `getMyYalemoji` function and receives the avatar's
// public asset URLs, never a key.
//
// ymeets signs people in with Google, so the session carries a verified email
// rather than a NetID. The NetID is resolved server-side from that verified
// @yale.edu email through the Yalies API; it is never taken from the client.
//
// Results follow the reference contract:
//   null      — confirmed: no avatar (or no Yale identity to look one up for)
//   undefined — unavailable right now (no key, outage, invalid response)
// so an outage never reads as "make your Yalemoji".

export type YalemojiAvatar = {
  version: number;
  png_url: string;
  svg_url: string;
  background_url: string;
};

export type MyYalemoji = {
  netid: string | null;
  yalemoji: YalemojiAvatar | null;
};

/** The subset of a verified Firebase ID token this module reads. */
export type VerifiedIdentity = {
  email?: string;
  email_verified?: boolean;
};

const NETID_PATTERN = /^[a-z][a-z0-9]*$/i;
const YALE_EMAIL_PATTERN = /^[^\s@]+@yale\.edu$/i;
const TIMEOUT_MS = 3000;

/** NetIDs don't change, so a resolved NetID is reused for a while per server instance. */
const NETID_REUSE_MS = 6 * 60 * 60 * 1000;
/** A "not in the directory" answer is retried sooner (new students get added). */
const NETID_MISS_REUSE_MS = 10 * 60 * 1000;
const NETID_CACHE_MAX = 1000;
const netidCache = new Map<string, { at: number; netid: string | null }>();

function isLocalHost(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

/**
 * The origin in `value` (or `fallback`): https only, plain http on localhost
 * while developing, never with embedded credentials.
 */
function serviceOrigin(value: string | undefined, fallback: string): URL {
  const origin = new URL(value || fallback);
  const devLocal =
    origin.protocol === "http:" &&
    isLocalHost(origin.hostname) &&
    process.env.NODE_ENV === "development";
  if (
    origin.username ||
    origin.password ||
    !(origin.protocol === "https:" || devLocal)
  ) {
    throw new Error("Invalid service URL");
  }
  return origin;
}

function isAssetUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** The four public avatar fields, checked; anything else is dropped. */
export function parseAvatar(value: unknown): YalemojiAvatar | undefined {
  if (!value || typeof value !== "object") return undefined;
  const avatar = value as Partial<YalemojiAvatar>;
  if (
    typeof avatar.version !== "number" ||
    !Number.isSafeInteger(avatar.version) ||
    avatar.version < 1 ||
    !isAssetUrl(avatar.png_url) ||
    !isAssetUrl(avatar.svg_url) ||
    !isAssetUrl(avatar.background_url)
  ) {
    return undefined;
  }
  return {
    version: avatar.version,
    png_url: avatar.png_url,
    svg_url: avatar.svg_url,
    background_url: avatar.background_url,
  };
}

/**
 * The Yalemoji avatar of `netid`. Only the backend sends the app key.
 * null: Yalemoji confirmed there is none (404); undefined: unavailable.
 */
export async function getYalemojiAvatar(
  netid: string,
): Promise<YalemojiAvatar | null | undefined> {
  const key = process.env.YALEMOJI_API_KEY;
  if (!key || !NETID_PATTERN.test(netid)) return undefined;
  try {
    const response = await fetch(
      new URL(
        `/api/v1/users/${encodeURIComponent(netid.toLowerCase())}`,
        serviceOrigin(process.env.YALEMOJI_API_URL, "https://www.yalemoji.com"),
      ),
      {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        // The apex domain redirects to www; never follow a redirect with the key.
        redirect: "error",
      },
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`status ${response.status}`);
    const body = (await response.json()) as { avatar?: unknown } | null;
    const parsed = parseAvatar(body?.avatar);
    if (!parsed) throw new Error("invalid avatar response");
    return parsed;
  } catch (error) {
    // An optional avatar service must never break ymeets. No headers logged.
    console.warn(
      `[Yalemoji] Avatar lookup unavailable (${(error as Error).message}); using initials.`,
    );
    return undefined;
  }
}

/**
 * The NetID behind a verified @yale.edu email, via the Yalies directory.
 * null: not a Yale identity, or not in the directory; undefined: unavailable.
 */
export async function resolveNetid(
  identity: VerifiedIdentity,
): Promise<string | null | undefined> {
  const email = identity.email?.trim();
  if (!email || identity.email_verified !== true) return null;
  if (!YALE_EMAIL_PATTERN.test(email)) return null;
  const normalized = email.toLowerCase();

  const now = Date.now();
  const cached = netidCache.get(normalized);
  if (cached) {
    const reuse = cached.netid ? NETID_REUSE_MS : NETID_MISS_REUSE_MS;
    if (now - cached.at < reuse) return cached.netid;
    netidCache.delete(normalized);
  }

  const key = process.env.YALIES_API_KEY;
  if (!key) return undefined;
  try {
    const response = await fetch(
      new URL(
        "/v3/people",
        serviceOrigin(process.env.YALIES_API_URL, "https://api.yalies.io"),
      ),
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        // Directory emails can be mixed case and the filter is exact.
        body: JSON.stringify({
          filters: { email: [...new Set([email, normalized])] },
          page_size: 5,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: "error",
      },
    );
    if (!response.ok) throw new Error(`status ${response.status}`);
    const people = (await response.json()) as unknown;
    if (!Array.isArray(people)) throw new Error("invalid directory response");

    const netids = new Set<string>();
    for (const person of people) {
      if (!person || typeof person !== "object") continue;
      const { email: personEmail, netid } = person as Record<string, unknown>;
      if (
        typeof personEmail === "string" &&
        personEmail.trim().toLowerCase() === normalized &&
        typeof netid === "string" &&
        NETID_PATTERN.test(netid.trim())
      ) {
        netids.add(netid.trim().toLowerCase());
      }
    }
    // Zero matches: not in the directory. Several: ambiguous, so show no one's avatar.
    const netid = netids.size === 1 ? [...netids][0] : null;

    if (netidCache.size >= NETID_CACHE_MAX) {
      const oldest = netidCache.keys().next().value;
      if (oldest !== undefined) netidCache.delete(oldest);
    }
    netidCache.set(normalized, { at: now, netid });
    return netid;
  } catch (error) {
    console.warn(
      `[Yalemoji] NetID lookup unavailable (${(error as Error).message}); using initials.`,
    );
    return undefined;
  }
}

/**
 * The signed-in person's NetID and Yalemoji, or undefined when either lookup
 * is unavailable right now.
 */
export async function getMyYalemoji(
  identity: VerifiedIdentity,
): Promise<MyYalemoji | undefined> {
  const netid = await resolveNetid(identity);
  if (netid === undefined) return undefined;
  if (netid === null) return { netid: null, yalemoji: null };
  const yalemoji = await getYalemojiAvatar(netid);
  if (yalemoji === undefined) return undefined;
  return { netid, yalemoji };
}

/** For tests: forget resolved NetIDs. */
export function clearNetidCache(): void {
  netidCache.clear();
}
