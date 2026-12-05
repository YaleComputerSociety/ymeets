// Run with `npm test` in functions/ (builds to lib/ first).
import { test, afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import {
  getYalemojiAvatar,
  resolveNetid,
  getMyYalemoji,
  clearNetidCache,
} from "../lib/yalemoji.js";

const originalEnv = { ...process.env };
const avatar = {
  version: 3,
  png_url: "https://storage.googleapis.com/assets/opaque/3/avatar.png",
  svg_url: "https://storage.googleapis.com/assets/opaque/3/avatar.svg",
  background_url:
    "https://storage.googleapis.com/assets/opaque/3/background.svg",
};
const yale = { email: "Jane.Doe@yale.edu", email_verified: true };
const person = { netid: "jd123", email: "jane.doe@yale.edu", first_name: "Jane" };

beforeEach(() => {
  clearNetidCache();
  process.env.YALEMOJI_API_KEY = "test-yalemoji-key";
  process.env.YALIES_API_KEY = "test-yalies-key";
  delete process.env.YALEMOJI_API_URL;
  delete process.env.YALIES_API_URL;
  mock.method(console, "warn", () => {});
});

afterEach(() => {
  mock.restoreAll();
  process.env = { ...originalEnv };
});

/** Routes fake fetches: Yalies directory by POST /v3/people, Yalemoji by /api/v1/users. */
function serve({ directory = [person], directoryStatus = 200, moji = { avatar }, mojiStatus = 200 } = {}) {
  return mock.method(globalThis, "fetch", async (url) => {
    const path = new URL(String(url)).pathname;
    if (path === "/v3/people") return Response.json(directory, { status: directoryStatus });
    return Response.json(moji, { status: mojiStatus });
  });
}

// --- Yalemoji avatar lookup -------------------------------------------------

test("looks up the NetID with a server-only bearer key and returns only the four public fields", async () => {
  const fetch = serve({ moji: { netid: "abc123", avatar: { ...avatar, private_data: "hidden" } } });
  assert.deepEqual(await getYalemojiAvatar("ABC123"), avatar);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(String(url), "https://www.yalemoji.com/api/v1/users/abc123");
  assert.deepEqual(options.headers, { Authorization: "Bearer test-yalemoji-key" });
  assert.equal(options.redirect, "error");
  assert.ok(options.signal instanceof AbortSignal);
});

test("no configured key or an invalid NetID skips the lookup", async () => {
  const fetch = serve();
  assert.equal(await getYalemojiAvatar("../someone"), undefined);
  delete process.env.YALEMOJI_API_KEY;
  assert.equal(await getYalemojiAvatar("abc123"), undefined);
  assert.equal(fetch.mock.callCount(), 0);
});

test("404 means no Yalemoji, and a later saved avatar is discovered", async () => {
  const fetch = serve({ moji: { error: "not_found" }, mojiStatus: 404 });
  assert.equal(await getYalemojiAvatar("abc123"), null);
  fetch.mock.mockImplementation(async () => Response.json({ avatar }));
  assert.deepEqual(await getYalemojiAvatar("abc123"), avatar);
});

test("auth errors, rate limits, outages and timeouts are unavailable, not missing", async () => {
  const fetch = serve();
  for (const status of [401, 429, 503]) {
    fetch.mock.mockImplementation(async () => Response.json({ error: "x" }, { status }));
    // oxlint-disable-next-line no-await-in-loop -- each case swaps the mock
    assert.equal(await getYalemojiAvatar("abc123"), undefined);
  }
  fetch.mock.mockImplementation(async () => {
    throw new DOMException("Timed out", "TimeoutError");
  });
  assert.equal(await getYalemojiAvatar("abc123"), undefined);
});

test("rejects malformed avatars and unsafe asset URLs", async () => {
  const fetch = serve();
  for (const invalid of [
    null,
    {},
    { ...avatar, version: 0 },
    { ...avatar, version: 1.5 },
    { ...avatar, png_url: "javascript:alert(1)" },
    { ...avatar, svg_url: "https://user:pw@cdn.example/a.svg" },
    { ...avatar, background_url: "http://cdn/background.svg" },
  ]) {
    fetch.mock.mockImplementation(async () => Response.json({ avatar: invalid }));
    // oxlint-disable-next-line no-await-in-loop -- each case swaps the mock
    assert.equal(await getYalemojiAvatar("abc123"), undefined);
  }
});

test("permits a local Yalemoji server only in development", async () => {
  const fetch = serve();
  process.env.NODE_ENV = "development";
  process.env.YALEMOJI_API_URL = "http://localhost:3002";
  assert.deepEqual(await getYalemojiAvatar("abc123"), avatar);
  assert.equal(String(fetch.mock.calls[0].arguments[0]), "http://localhost:3002/api/v1/users/abc123");
  process.env.YALEMOJI_API_URL = "http://yalemoji.com";
  assert.equal(await getYalemojiAvatar("abc123"), undefined);
  process.env.NODE_ENV = "production";
  process.env.YALEMOJI_API_URL = "http://localhost:3002";
  assert.equal(await getYalemojiAvatar("abc123"), undefined);
  assert.equal(fetch.mock.callCount(), 1);
});

test("never logs the key", async () => {
  serve({ mojiStatus: 500, moji: {} });
  await getYalemojiAvatar("abc123");
  for (const call of console.warn.mock.calls) {
    assert.ok(!JSON.stringify(call.arguments).includes("test-yalemoji-key"));
  }
});

// --- NetID resolution from the verified Google email ------------------------

test("resolves a verified Yale email to its NetID through the Yalies directory", async () => {
  const fetch = serve();
  assert.equal(await resolveNetid(yale), "jd123");
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(String(url), "https://api.yalies.io/v3/people");
  assert.equal(options.method, "POST");
  assert.equal(options.headers.Authorization, "Bearer test-yalies-key");
  assert.equal(options.redirect, "error");
  assert.deepEqual(JSON.parse(options.body).filters, {
    email: ["Jane.Doe@yale.edu", "jane.doe@yale.edu"],
  });
});

test("unverified, missing and non-Yale emails have no NetID and make no request", async () => {
  const fetch = serve();
  assert.equal(await resolveNetid({ email: "jane.doe@yale.edu", email_verified: false }), null);
  assert.equal(await resolveNetid({ email: "jane@gmail.com", email_verified: true }), null);
  assert.equal(await resolveNetid({ email: "jane@yale.edu.evil.com", email_verified: true }), null);
  assert.equal(await resolveNetid({ email_verified: true }), null);
  assert.equal(fetch.mock.callCount(), 0);
});

test("only an exact, unambiguous email match counts", async () => {
  serve({ directory: [{ netid: "zz9", email: "someone.else@yale.edu" }] });
  assert.equal(await resolveNetid(yale), null);
  clearNetidCache();
  mock.restoreAll();
  mock.method(console, "warn", () => {});
  serve({ directory: [person, { netid: "jd456", email: "jane.doe@yale.edu" }] });
  assert.equal(await resolveNetid(yale), null);
});

test("reuses a resolved NetID instead of asking Yalies every time", async () => {
  const fetch = serve();
  assert.equal(await resolveNetid(yale), "jd123");
  assert.equal(await resolveNetid({ ...yale, email: "jane.doe@yale.edu" }), "jd123");
  assert.equal(fetch.mock.callCount(), 1);
});

test("a directory outage or missing key is unavailable, and is not cached", async () => {
  const fetch = serve({ directoryStatus: 503 });
  assert.equal(await resolveNetid(yale), undefined);
  fetch.mock.mockImplementation(async () => Response.json([person]));
  assert.equal(await resolveNetid(yale), "jd123");
  clearNetidCache();
  delete process.env.YALIES_API_KEY;
  assert.equal(await resolveNetid(yale), undefined);
});

// --- The endpoint's combined answer -----------------------------------------

test("returns the NetID and avatar for a Yale user with a Yalemoji", async () => {
  serve();
  assert.deepEqual(await getMyYalemoji(yale), { netid: "jd123", yalemoji: avatar });
});

test("returns a null avatar for a Yale user without a Yalemoji", async () => {
  serve({ mojiStatus: 404, moji: {} });
  assert.deepEqual(await getMyYalemoji(yale), { netid: "jd123", yalemoji: null });
});

test("returns no NetID and no avatar for a non-Yale account, without calling Yalemoji", async () => {
  const fetch = serve();
  assert.deepEqual(await getMyYalemoji({ email: "a@gmail.com", email_verified: true }), {
    netid: null,
    yalemoji: null,
  });
  assert.equal(fetch.mock.callCount(), 0);
});

test("an upstream failure is unavailable rather than 'no Yalemoji'", async () => {
  serve({ mojiStatus: 503, moji: {} });
  assert.equal(await getMyYalemoji(yale), undefined);
});
