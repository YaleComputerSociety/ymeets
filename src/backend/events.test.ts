// events imports firebase, so without this mock, the test file initializes the app.
jest.mock('./firebase', () => ({ __esmodule: true }));

import * as events from './events';
import type { Event } from '../types';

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
      dates: [],
      startTime: new Date(), // minutes; min: 0, max 24*60 = 1440
      endTime: new Date(), // minutes; min: 0, max 24*60 = 1440
      plausibleLocations: ['HH17', 'Sterling'],
      timeZone: 'America/New_York',
      participants: [],
      dateCreated: new Date(),
    },
    participants: [],
  });
});

describe('(get|set)WorkingEvent', () => {
  it('accurately gets and sets the working event', () => {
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
});

describe('isLiteEvent', () => {
  it('returns false for missing mode', () => {
    expect(events.isLiteEvent()).toBe(false);
  });

  it.each([
    [false, 'full'],
    [true, 'lite']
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
