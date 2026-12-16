// events imports firebase, so without this mock, the test file initializes the app.
jest.mock('./firebase', () => ({ __esmodule: true }));

import * as events from './events';

beforeEach(() => {
  // Defensive setter to avoid singleton-module shenanigans.
  // I'm not actually sure whether that's a problem when running with Jest.
  // Also, are parallel tests a problem?
  events.setWorkingEvent({
    publicId: 'ABABAB',
    details: {
      name: 'name',
      adminName: 'string',
      description: 'description',
      adminAccountId: 'WJCCE0YA2fY5gpPxG58l8Ax3T9m2',
      dates: [
        new Date('2000-01-01Z'),
        new Date('2000-01-02Z'),
        new Date('2000-01-03Z'),
      ],
      startTime: new Date('2000-01-01T01:30Z'),
      endTime: new Date('2000-01-01T02:15Z'),
      plausibleLocations: ['HH17', 'Sterling'],
      timeZone: 'America/New_York',
      dateCreated: new Date('2000-01-01T12:00Z'),
      // Undocumented but expected that this matches participants[i].accountId
      participants: ['a', 'b', ''],
    },
    participants: [
      {
        name: 'a',
        accountId: 'A',
        availability: [
          [true, false, true],
          [false, true, false],
          [true, false, true],
        ],
        location: ['HH17'],
      },
      {
        name: 'b',
        accountId: 'B',
        availability: [
          [false, false, false],
          [true, true, true],
          [false, false, false],
        ],
        location: ['Sterling'],
      },
      {
        name: 'c',
        accountId: '', // Logged-out user
        availability: [
          [false, true, false],
          [true, false, true],
          [false, true, false],
        ],
        location: [],
      },
    ],
  });
});

test('getWorkingEvent and setWorkingEvent round-trip correctly', () => {
  const newEvent = {
    publicId: 'CDCD',
    details: {
      name: 'new name',
      adminName: 'new admin name',
      description: 'new description',
      adminAccountId: 'new admin account id',
      dates: [],
      startTime: new Date(), // minutes; min: 0, max 24*60 = 1440
      endTime: new Date(), // minutes; min: 0, max 24*60 = 1440
      plausibleLocations: ['WLH'],
      timeZone: 'America/Chicago',
      participants: [],
      dateCreated: new Date(),
    },
    participants: [],
  };
  events.setWorkingEvent(newEvent);
  expect(events.getWorkingEvent()).toStrictEqual(newEvent);
});

describe('isLiteEvent', () => {
  it('returns false for missing mode', () => {
    expect(events.isLiteEvent()).toBe(false);
  });

  it.each([
    [false, 'full'],
    [true, 'lite'],
  ] as const)('returns %p for mode %p', (expecting, mode) => {
    events.getWorkingEvent().details.mode = mode;
    expect(events.isLiteEvent()).toBe(expecting);
  });
});

describe('getExpireAt', () => {
  it('returns undefined for missing expiration', () => {
    expect(events.getExpireAt()).toBeUndefined();
  });

  it('returns the correct date after setting the expiration', () => {
    const date = new Date();
    events.getWorkingEvent().expireAt = date;
    expect(events.getExpireAt()).toStrictEqual(date);
  });
});

// This function is marked as internal use but is actually exported. If it's fixed to no longer be
// exported, this test is safe to remove, but the function is part of the API until then.
describe('getParticipantIndex', () => {
  it('returns the index of matching logged-in account IDs', () => {
    expect(events.getParticipantIndex('', 'A')).toBe(0);
  });

  it('prioritizes account ID above account names', () => {
    expect(events.getParticipantIndex('a', 'B')).toBe(1);
  });

  it('returns the index of matching logged-out name', () => {
    expect(events.getParticipantIndex('c', '')).toBe(2);
  });

  it('returns undefined for missing participants', () => {
    expect(events.getParticipantIndex('x', 'y')).toBeUndefined();
  });
});

test('getEventName returns the event name', () => {
  expect(events.getEventName()).toBe('name');
});

test('getEventDescription returns the description', () => {
  expect(events.getEventDescription()).toBe('description');
});

describe('getAvailabilityByName', () => {
  it('returns the matching availablity', () => {
    const a = events.getAvailabilityByName('a');
    expect(a).toStrictEqual([
      [true, false, true],
      [false, true, false],
      [true, false, true],
    ]);
    const b = events.getAvailabilityByName('b');
    expect(b).toStrictEqual([
      [false, false, false],
      [true, true, true],
      [false, false, false],
    ]);
    const c = events.getAvailabilityByName('c');
    expect(c).toStrictEqual([
      [false, true, false],
      [true, false, true],
      [false, true, false]
    ]);
  });

  it('returns undefined for missing IDs', () => {
    expect(events.getAvailabilityByName('d')).toBeUndefined();
  });
});

describe('getAvailalibilityByAccountId', () => {
  it('returns the matching availability', () => {
    const a = events.getAvailabilityByAccountId('A');
    expect(a).toStrictEqual([
      [true, false, true],
      [false, true, false],
      [true, false, true],
    ]);
    const b = events.getAvailabilityByAccountId('B');
    expect(b).toStrictEqual([
      [false, false, false],
      [true, true, true],
      [false, false, false],
    ]);
  });

  it('returns undefined for missing names', () => {
    expect(events.getAvailabilityByAccountId('a')).toBeUndefined();
  });
});

test('getAllAvailabilitiesNames returns all participant names', () => {
  expect(events.getAllAvailabilitiesNames()).toStrictEqual(['a', 'b', 'c']);
});

test('getAllAvailabilitiesIDs returns participants fields', () => {
  expect(events.getAllAvailabilitiesIDs()).toStrictEqual(['a', 'b', '']);
});

test('getAllAvailabilities returns all availability arrays', () => {
  expect(events.getAllAvailabilities()).toStrictEqual([
    [
      [true, false, true],
      [false, true, false],
      [true, false, true],
    ],
    [
      [false, false, false],
      [true, true, true],
      [false, false, false],
    ],
    [
      [false, true, false],
      [true, false, true],
      [false, true, false],
    ]
  ]);
});
