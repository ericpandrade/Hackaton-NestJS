import { describe, expect, it } from 'vitest';
import { createHackatonSchema, updateHackatonSchema } from './hackaton.schema.js';

// Dates are relative to "now" so the suite does not rot as the calendar moves.
const DAY = 24 * 60 * 60 * 1000;
const fromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();

const valid = {
  name: 'Hack 2026',
  startDate: fromNow(10),
  endDate: fromNow(12),
};

const messagesOf = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message) ?? [];

describe('createHackatonSchema', () => {
  it('accepts a minimal body, defaulting isActive to true and parsing dates', () => {
    const result = createHackatonSchema.parse(valid);
    expect(result.isActive).toBe(true);
    expect(result.description).toBeUndefined();
    expect(result.startDate).toBeInstanceOf(Date);
  });

  it('requires a name', () => {
    expect(createHackatonSchema.safeParse({ ...valid, name: '  ' }).success).toBe(false);
  });

  it('rejects an end date that is not after the start date', () => {
    const body = { ...valid, endDate: valid.startDate };
    expect(createHackatonSchema.safeParse(body).success).toBe(false);
  });

  it('rejects dates that are not ISO 8601 with an offset', () => {
    expect(createHackatonSchema.safeParse({ ...valid, startDate: '2099-12-10' }).success).toBe(false);
    expect(createHackatonSchema.safeParse({ ...valid, startDate: null }).success).toBe(false);
  });

  it('does not let a client choose the author', () => {
    const result = createHackatonSchema.parse({ ...valid, authorId: 'someone-else' });
    expect(result).not.toHaveProperty('authorId');
  });

  describe('future dates', () => {
    it('rejects a start date in the past', () => {
      const result = createHackatonSchema.safeParse({ ...valid, startDate: fromNow(-1) });
      expect(result.success).toBe(false);
      expect(messagesOf(result)).toContain('startDate must be a future date');
    });

    it('rejects an end date in the past', () => {
      const result = createHackatonSchema.safeParse({
        ...valid,
        startDate: fromNow(-3),
        endDate: fromNow(-1),
      });
      expect(result.success).toBe(false);
      expect(messagesOf(result)).toContain('endDate must be a future date');
    });

    it('rejects a hackaton that started in the past even if it ends in the future', () => {
      const result = createHackatonSchema.safeParse({
        ...valid,
        startDate: fromNow(-1),
        endDate: fromNow(1),
      });
      expect(messagesOf(result)).toEqual(['startDate must be a future date']);
    });

    it('rejects "right now": a start date that has just passed', () => {
      const result = createHackatonSchema.safeParse({ ...valid, startDate: new Date(Date.now() - 1000).toISOString() });
      expect(result.success).toBe(false);
    });

    it('accepts a start date a minute from now', () => {
      const startDate = new Date(Date.now() + 60_000).toISOString();
      expect(createHackatonSchema.safeParse({ ...valid, startDate }).success).toBe(true);
    });
  });
});

describe('updateHackatonSchema', () => {
  it('accepts a partial body', () => {
    expect(updateHackatonSchema.parse({ isActive: false })).toEqual({ isActive: false });
  });

  it('lets description be cleared with null', () => {
    expect(updateHackatonSchema.parse({ description: null })).toEqual({ description: null });
  });

  it('rejects an empty body', () => {
    expect(updateHackatonSchema.safeParse({}).success).toBe(false);
    expect(updateHackatonSchema.safeParse({ authorId: 'x' }).success).toBe(false);
  });

  it('rejects dates sent together in the wrong order', () => {
    const body = { startDate: valid.endDate, endDate: valid.startDate };
    expect(updateHackatonSchema.safeParse(body).success).toBe(false);
  });

  describe('future dates', () => {
    it('rejects a new start date in the past', () => {
      const result = updateHackatonSchema.safeParse({ startDate: fromNow(-1) });
      expect(messagesOf(result)).toEqual(['startDate must be a future date']);
    });

    it('rejects a new end date in the past', () => {
      const result = updateHackatonSchema.safeParse({ endDate: fromNow(-1) });
      expect(messagesOf(result)).toEqual(['endDate must be a future date']);
    });

    it('accepts new future dates', () => {
      expect(updateHackatonSchema.safeParse({ startDate: fromNow(3), endDate: fromNow(5) }).success).toBe(true);
    });

    it('does not check dates that were not sent, so an ongoing hackaton can be deactivated', () => {
      expect(updateHackatonSchema.safeParse({ isActive: false }).success).toBe(true);
      expect(updateHackatonSchema.safeParse({ name: 'Renamed' }).success).toBe(true);
    });
  });
});
