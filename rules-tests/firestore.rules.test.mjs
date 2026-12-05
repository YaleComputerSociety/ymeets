// Firestore security rules tests. Runs against the local emulator only.
//   npm run test:rules
// "works" tests are real app flows that must keep working.
// "blocks" tests are abuse that the rules must reject.

import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  setLogLevel,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

const ADMIN = 'admin-uid';
const ALICE = 'alice-uid';
const MALLORY = 'mallory-uid';
const EVENT = 'ABC123';
const LITE = 'LITE01';
const LITE_EXPIRY = Timestamp.fromMillis(Date.now() + 7 * 24 * 3600 * 1000);

let env;

// Contexts mirror how the app signs people in.
const google = (uid) =>
  env
    .authenticatedContext(uid, {
      email: `${uid}@yale.edu`,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const guest = (uid = 'anon-uid') =>
  env
    .authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } })
    .firestore();
const nobody = () => env.unauthenticatedContext().firestore();

before(async () => {
  // Blocked writes are expected here; don't log each PERMISSION_DENIED
  setLogLevel('silent');
  env = await initializeTestEnvironment({
    projectId: 'demo-ymeets',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

after(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', ADMIN), { email: 'admin@yale.edu', userEvents: [] });
    await setDoc(doc(db, 'users', ALICE), { email: 'alice@yale.edu', userEvents: [] });
    await setDoc(doc(db, 'emails', 'shard0'), { shardIndex: 0, emails: ['x@yale.edu'] });
    await setDoc(doc(db, 'events', EVENT), {
      publicId: EVENT,
      details: { name: 'Club meeting', adminAccountId: ADMIN, dates: [], emailAdmin: false },
      participants: [ADMIN, ALICE],
    });
    await setDoc(doc(db, 'events', EVENT, 'participants', ALICE), {
      name: 'Alice', accountId: ALICE, email: 'alice@yale.edu', availability: '[]',
    });
    await setDoc(doc(db, 'events', EVENT, 'participants', 'Bob'), {
      name: 'Bob', accountId: '', email: '', availability: '[]',
    });
    await setDoc(doc(db, 'events', LITE), {
      publicId: LITE,
      details: { name: 'Lite', adminAccountId: '', mode: 'lite' },
      participants: [],
      expireAt: LITE_EXPIRY,
    });
  });
});

describe('users', () => {
  it('works: a user reads and updates their own doc', async () => {
    const db = google(ALICE);
    await assertSucceeds(getDoc(doc(db, 'users', ALICE)));
    await assertSucceeds(
      setDoc(doc(db, 'users', ALICE), { selectedCalendarIDs: ['c'] }, { merge: true })
    );
  });

  it('works: a guest creates their own user doc on sign-in', async () => {
    await assertSucceeds(setDoc(doc(guest('anon-1'), 'users', 'anon-1'), { email: '' }));
  });

  it('blocks: reading someone else\'s user doc', async () => {
    await assertFails(getDoc(doc(nobody(), 'users', ALICE)));
    await assertFails(getDoc(doc(google(MALLORY), 'users', ALICE)));
  });

  it('blocks: listing all users', async () => {
    await assertFails(getDocs(collection(nobody(), 'users')));
    await assertFails(getDocs(collection(google(MALLORY), 'users')));
  });

  it('blocks: writing or deleting someone else\'s user doc', async () => {
    await assertFails(setDoc(doc(nobody(), 'users', ALICE), { userEvents: [] }));
    await assertFails(updateDoc(doc(google(MALLORY), 'users', ALICE), { userEvents: [] }));
    await assertFails(deleteDoc(doc(google(MALLORY), 'users', ALICE)));
  });
});

describe('emails', () => {
  it('works: a Google user loads invite suggestions', async () => {
    await assertSucceeds(getDocs(collection(google(ALICE), 'emails')));
  });

  it('blocks: signed-out visitors and guests reading the email list', async () => {
    await assertFails(getDocs(collection(nobody(), 'emails')));
    await assertFails(getDocs(collection(guest(), 'emails')));
  });

  it('blocks: writing the email list', async () => {
    await assertFails(setDoc(doc(google(ALICE), 'emails', 'shard9'), { emails: [] }));
  });
});

describe('events', () => {
  it('works: anyone opens an event by its code', async () => {
    await assertSucceeds(getDoc(doc(nobody(), 'events', EVENT)));
  });

  it('blocks: listing every event', async () => {
    await assertFails(getDocs(collection(nobody(), 'events')));
    await assertFails(getDocs(collection(google(MALLORY), 'events')));
  });

  it('works: a Google user creates a full event', async () => {
    await assertSucceeds(
      setDoc(doc(google(ALICE), 'events', 'NEW001'), {
        publicId: 'NEW001',
        details: { name: 'x', adminAccountId: ALICE },
        participants: [ALICE],
      })
    );
  });

  it('works: anyone creates a lite event', async () => {
    await assertSucceeds(
      setDoc(doc(nobody(), 'events', 'LITE02'), {
        publicId: 'LITE02',
        details: { name: 'x', adminAccountId: '', mode: 'lite' },
        participants: [],
        expireAt: LITE_EXPIRY,
      })
    );
  });

  it('works: the admin edits details and toggles email notifications', async () => {
    const db = google(ADMIN);
    await assertSucceeds(updateDoc(doc(db, 'events', EVENT), { 'details.name': 'Renamed' }));
    await assertSucceeds(updateDoc(doc(db, 'events', EVENT), { 'details.emailAdmin': true }));
  });

  it('works: a Google user joins, and re-saving is a no-op', async () => {
    const db = google(MALLORY);
    await assertSucceeds(updateDoc(doc(db, 'events', EVENT), { participants: arrayUnion(MALLORY) }));
    await assertSucceeds(updateDoc(doc(db, 'events', EVENT), { participants: arrayUnion(MALLORY) }));
  });

  it('works: a Google user joins a lite event', async () => {
    await assertSucceeds(
      updateDoc(doc(google(ALICE), 'events', LITE), { participants: arrayUnion(ALICE) })
    );
  });

  it('works: the admin schedules the meeting and marks late requests added', async () => {
    const db = google(ADMIN);
    await assertSucceeds(
      updateDoc(doc(db, 'events', EVENT), {
        'details.chosenStartDate': new Date(),
        'details.chosenEndDate': new Date(),
        'details.invitedEmails': ['alice@yale.edu'],
      })
    );
    await assertSucceeds(updateDoc(doc(db, 'events', EVENT), { 'details.invitedEmails': arrayUnion('x@yale.edu') }));
    await assertSucceeds(updateDoc(doc(db, 'events', EVENT), { 'details.emailAdminLateRequests': false }));
  });

  it('blocks: a non-admin renaming the event or changing its dates', async () => {
    const db = google(MALLORY);
    await assertFails(updateDoc(doc(db, 'events', EVENT), { 'details.name': 'pwned' }));
    await assertFails(updateDoc(doc(db, 'events', EVENT), { 'details.dates': ['x'] }));
  });

  it('blocks: a non-admin adding someone else or removing a participant', async () => {
    const db = google(MALLORY);
    await assertFails(updateDoc(doc(db, 'events', EVENT), { participants: arrayUnion('victim') }));
    await assertFails(updateDoc(doc(db, 'events', EVENT), { participants: arrayRemove(ALICE) }));
  });

  it('blocks: a guest editing a full event', async () => {
    await assertFails(updateDoc(doc(guest(), 'events', EVENT), { 'details.name': 'pwned' }));
  });

  it('blocks: a non-admin deleting the event', async () => {
    await assertFails(deleteDoc(doc(google(MALLORY), 'events', EVENT)));
  });
});

describe('participants', () => {
  const part = (db, ev, id) => doc(db, 'events', ev, 'participants', id);

  it('works: anyone with the code lists an event\'s participants', async () => {
    await assertSucceeds(getDocs(collection(nobody(), 'events', EVENT, 'participants')));
  });

  it('works: a Google user creates and updates their own row', async () => {
    const db = google(MALLORY);
    const row = { name: 'M', accountId: MALLORY, email: 'm@yale.edu', availability: '[]' };
    await assertSucceeds(setDoc(part(db, EVENT, MALLORY), row));
    await assertSucceeds(setDoc(part(db, EVENT, MALLORY), { ...row, availability: '[1]' }));
  });

  it('works: a guest creates a name-keyed row, on full and lite events', async () => {
    const db = guest();
    await assertSucceeds(
      setDoc(part(db, EVENT, 'Carol'), { name: 'Carol', accountId: '', email: '', availability: '[]' })
    );
    await assertSucceeds(
      setDoc(part(db, LITE, 'Carol'), {
        name: 'Carol', accountId: '', email: '', availability: '[]', expireAt: LITE_EXPIRY,
      })
    );
  });

  it('works: anyone signed in edits a guest row\'s availability', async () => {
    await assertSucceeds(updateDoc(part(guest(), EVENT, 'Bob'), { availability: '[1]' }));
  });

  it('works: a guest upgrades to a Google account (row moves to their uid)', async () => {
    const db = google(MALLORY);
    const batch = writeBatch(db);
    batch.set(part(db, EVENT, MALLORY), {
      name: 'Mallory', email: 'm@yale.edu', accountId: MALLORY, availability: '[]',
    });
    batch.update(doc(db, 'events', EVENT), { participants: arrayUnion(MALLORY) });
    batch.delete(part(db, EVENT, 'Bob'));
    await assertSucceeds(batch.commit());
  });

  it('works: a Google user asks to be added to the calendar invite', async () => {
    await assertSucceeds(
      updateDoc(part(google(ALICE), EVENT, ALICE), {
        inviteRequestedAt: new Date(), email: 'alice@yale.edu',
      })
    );
  });

  it('works: the admin remaps someone\'s availability', async () => {
    await assertSucceeds(updateDoc(part(google(ADMIN), EVENT, ALICE), { availability: '[9]' }));
  });

  it('works: the admin deletes the event and all rows in one batch', async () => {
    const db = google(ADMIN);
    const batch = writeBatch(db);
    batch.delete(part(db, EVENT, ALICE));
    batch.delete(part(db, EVENT, 'Bob'));
    batch.delete(doc(db, 'events', EVENT));
    await assertSucceeds(batch.commit());
  });

  it('blocks: creating a row under someone else\'s account', async () => {
    const db = google(MALLORY);
    await assertFails(
      setDoc(part(db, EVENT, 'victim'), { name: 'V', accountId: 'victim', email: 'v@yale.edu', availability: '[]' })
    );
    await assertFails(
      setDoc(part(db, EVENT, MALLORY), { name: 'V', accountId: 'victim', email: 'v@yale.edu', availability: '[]' })
    );
  });

  it('blocks: a guest row whose ID is not its name (e.g. a victim\'s uid)', async () => {
    await assertFails(
      setDoc(part(guest(), EVENT, 'victim-uid'), { name: 'Eve', accountId: '', email: '', availability: '[]' })
    );
  });

  it('blocks: editing another Google user\'s row', async () => {
    await assertFails(updateDoc(part(google(MALLORY), EVENT, ALICE), { availability: '[]' }));
  });

  it('blocks: signed-out writes', async () => {
    await assertFails(
      setDoc(part(nobody(), EVENT, 'Zed'), { name: 'Zed', accountId: '', email: '', availability: '[]' })
    );
  });
});
