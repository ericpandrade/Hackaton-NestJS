import { describe, expect, it } from 'vitest';
import { HackatonController } from './hackaton.controller.js';

// Better Auth's global AuthGuard reads these metadata keys to decide who may call a route.
const meta = (key: string, handler: keyof HackatonController) =>
  Reflect.getMetadata(key, HackatonController.prototype[handler]) as unknown;

describe('HackatonController route protection', () => {
  it.each(['create', 'update', 'remove', 'findParticipants'] as const)(
    '%s is ADMIN only',
    (handler) => {
      expect(meta('ROLES', handler)).toEqual(['ADMIN']);
    },
  );

  it.each(['findAll', 'findOne'] as const)('%s can be browsed by anyone, signed in or not', (handler) => {
    expect(meta('PUBLIC', handler)).toBe(true);
    expect(meta('ROLES', handler)).toBeUndefined();
  });

  it('join is for PARTICIPANT users', () => {
    expect(meta('ROLES', 'join')).toEqual(['PARTICIPANT']);
    expect(meta('PUBLIC', 'join')).toBeUndefined();
  });
});
