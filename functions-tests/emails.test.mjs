// Tests for the email Cloud Functions, against the local emulators. Nothing is really sent:
// in the emulator the functions log the email instead.
//   npm run test:functions

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  connectAuthEmulator,
  getAuth,
  signInAnonymously,
  signInWithCredential,
} from 'firebase/auth';
import { doc, setDoc, setLogLevel } from 'firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from 'firebase/functions';

const PROJECT = 'demo-ymeets';
const EVENT = 'ABC123';
const AUTH_URL = 'http://127.0.0.1:9199';
const FUNCTIONS_PORT = 5101;

let env;
const apps = [];
let n = 0;

/** A separate signed-in browser session. */
async function session(signIn) {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'fake-key' }, `s${n++}`);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, AUTH_URL, { disableWarnings: true });
  const functions = getFunctions(app);
  connectFunctionsEmulator(functions, '127.0.0.1', FUNCTIONS_PORT);
  const user = signIn ? (await signIn(auth)).user : null;
  return {
    uid: user?.uid,
    call: (name, data) => httpsCallable(functions, name)(data).then((r) => r.data),
  };
}

// The auth emulator accepts an unsigned JSON "Google ID token"
const google = (sub, name) =>
  session((auth) =>
    signInWithCredential(
      auth,
      GoogleAuthProvider.credential(
        JSON.stringify({ sub, name, email: `${sub}@example.com`, email_verified: true })
      )
    )
  );
const guest = () => session((auth) => signInAnonymously(auth));
const nobody = () => session(null);

async function rejectsWith(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, `functions/${code}`);
    return true;
  });
}

let admin;
let alice;

before(async () => {
  setLogLevel('silent');
  env = await initializeTestEnvironment({ projectId: PROJECT });
  admin = await google('admin', 'Ada Admin');
  alice = await google('alice', 'Alice');
});

after(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env.cleanup();
});

async function seed({ emailAdmin = true } = {}) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'events', EVENT), {
      publicId: EVENT,
      details: { name: 'Club <b>meeting</b>', adminAccountId: admin.uid, emailAdmin },
      participants: [admin.uid, alice.uid],
    });
    await setDoc(doc(db, 'events', EVENT, 'participants', alice.uid), {
      name: 'Alice', accountId: alice.uid, email: 'alice@example.com', availability: '[]',
    });
    await setDoc(doc(db, 'events', EVENT, 'participants', 'Bob'), {
      name: 'Bob', accountId: '', email: '', availability: '[]',
    });
  });
}

describe('notifyAdminOfResponse', () => {
  beforeEach(() => seed());

  it('emails the admin when a Google user responds', async () => {
    assert.deepEqual(await alice.call('notifyAdminOfResponse', { eventId: EVENT }), { sent: 1 });
  });

  it('emails the admin when a guest responds', async () => {
    const bob = await guest();
    const result = await bob.call('notifyAdminOfResponse', { eventId: EVENT, participantName: 'Bob' });
    assert.deepEqual(result, { sent: 1 });
  });

  it('rate-limits repeat notifications from the same person', async () => {
    await alice.call('notifyAdminOfResponse', { eventId: EVENT });
    const again = await alice.call('notifyAdminOfResponse', { eventId: EVENT });
    assert.deepEqual(again, { sent: 0, reason: 'rate-limited' });
  });

  it('does nothing when notifications are off', async () => {
    await seed({ emailAdmin: false });
    const result = await alice.call('notifyAdminOfResponse', { eventId: EVENT });
    assert.deepEqual(result, { sent: 0, reason: 'notifications-off' });
  });

  it('does not email the admin about their own response', async () => {
    const result = await admin.call('notifyAdminOfResponse', { eventId: EVENT });
    assert.deepEqual(result, { sent: 0, reason: 'admin-self' });
  });

  it('blocks callers who have not responded', async () => {
    const mallory = await google('mallory', 'Mallory');
    await rejectsWith(
      mallory.call('notifyAdminOfResponse', { eventId: EVENT }),
      'failed-precondition'
    );
  });

  it("blocks a guest posing as a Google user's response", async () => {
    const eve = await guest();
    await rejectsWith(
      eve.call('notifyAdminOfResponse', { eventId: EVENT, participantName: alice.uid }),
      'permission-denied'
    );
  });

  it('blocks signed-out callers and bad event codes', async () => {
    await rejectsWith((await nobody()).call('notifyAdminOfResponse', { eventId: EVENT }), 'unauthenticated');
    await rejectsWith(alice.call('notifyAdminOfResponse', { eventId: '../x' }), 'invalid-argument');
    await rejectsWith(alice.call('notifyAdminOfResponse', { eventId: 'NOPE00' }), 'not-found');
  });
});

describe('notifyAdminOfInviteRequest', () => {
  beforeEach(() => seed());

  async function update(path, data) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), ...path), data, { merge: true });
    });
  }
  const requestInvite = () =>
    update(['events', EVENT, 'participants', alice.uid], { inviteRequestedAt: new Date() });

  it('emails the admin when someone asks to be added', async () => {
    await requestInvite();
    assert.deepEqual(await alice.call('notifyAdminOfInviteRequest', { eventId: EVENT }), { sent: 1 });
  });

  it('does nothing when the admin turned late requests off', async () => {
    await requestInvite();
    await update(['events', EVENT], { details: { emailAdminLateRequests: false } });
    const result = await alice.call('notifyAdminOfInviteRequest', { eventId: EVENT });
    assert.deepEqual(result, { sent: 0, reason: 'notifications-off' });
  });

  it('blocks callers who have not asked, and guests', async () => {
    await rejectsWith(alice.call('notifyAdminOfInviteRequest', { eventId: EVENT }), 'failed-precondition');
    await rejectsWith(
      (await guest()).call('notifyAdminOfInviteRequest', { eventId: EVENT }),
      'unauthenticated'
    );
  });
});

describe('sendEventInvites', () => {
  beforeEach(() => seed());
  const emails = (count) => Array.from({ length: count }, (_, i) => `p${i}@example.com`);

  it('lets the admin send invites, even from a lowercase link', async () => {
    const result = await admin.call('sendEventInvites', { eventId: EVENT, emails: emails(2) });
    assert.deepEqual(result, { sent: 2 });
    const lower = await admin.call('sendEventInvites', { eventId: EVENT.toLowerCase(), emails: emails(1) });
    assert.deepEqual(lower, { sent: 1 });
  });

  it('blocks anyone but the admin', async () => {
    await rejectsWith(
      alice.call('sendEventInvites', { eventId: EVENT, emails: emails(1) }),
      'permission-denied'
    );
    await rejectsWith(
      (await guest()).call('sendEventInvites', { eventId: EVENT, emails: emails(1) }),
      'unauthenticated'
    );
    await rejectsWith(
      (await nobody()).call('sendEventInvites', { eventId: EVENT, emails: emails(1) }),
      'unauthenticated'
    );
  });

  it('rejects too many or invalid recipients', async () => {
    await rejectsWith(
      admin.call('sendEventInvites', { eventId: EVENT, emails: emails(101) }),
      'invalid-argument'
    );
    await rejectsWith(
      admin.call('sendEventInvites', { eventId: EVENT, emails: ['not-an-email'] }),
      'invalid-argument'
    );
    await rejectsWith(
      admin.call('sendEventInvites', { eventId: EVENT, emails: [] }),
      'invalid-argument'
    );
  });

  it('caps invites per event per day', async () => {
    for (let i = 0; i < 2; i++) {
      await admin.call('sendEventInvites', { eventId: EVENT, emails: emails(100) });
    }
    await rejectsWith(
      admin.call('sendEventInvites', { eventId: EVENT, emails: emails(1) }),
      'resource-exhausted'
    );
  });

  it('caps invites per sender per day across events', async () => {
    const others = ['DEF456', 'GHI789'];
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      for (const id of others) {
        await setDoc(doc(db, 'events', id), {
          publicId: id, details: { name: 'x', adminAccountId: admin.uid }, participants: [],
        });
      }
    });
    // 300 total: the per-event max (200) on one event, plus 100 on another
    for (const id of [EVENT, EVENT, others[0]]) {
      await admin.call('sendEventInvites', { eventId: id, emails: emails(100) });
    }
    await rejectsWith(
      admin.call('sendEventInvites', { eventId: others[1], emails: emails(1) }),
      'resource-exhausted'
    );
  });
});

describe('old open relay', () => {
  it('sendEmail no longer exists', async () => {
    const anyone = await nobody();
    await assert.rejects(
      anyone.call('sendEmail', { to: 'victim@example.com', subject: 'hi', html: '<b>hi</b>' })
    );
  });
});
