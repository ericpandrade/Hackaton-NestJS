import { describe, expect, it } from 'vitest';
import { auth } from './auth.js';
import { USER_ROLES } from './user-roles.js';

describe('auth user role', () => {
  const role = auth.options.user?.additionalFields?.role;

  it('only allows PARTICIPANT and ADMIN', () => {
    expect(USER_ROLES).toEqual(['PARTICIPANT', 'ADMIN']);
    expect(role?.type).toEqual(['PARTICIPANT', 'ADMIN']);
  });

  it('defaults to PARTICIPANT', () => {
    expect(role?.defaultValue).toBe('PARTICIPANT');
  });

  it('cannot be set by the client on sign-up', () => {
    expect(role?.input).toBe(false);
  });
});
