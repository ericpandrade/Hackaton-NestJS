import { describe, expect, it } from 'vitest';
import { UserController } from './user.controller.js';

// Better Auth's global AuthGuard reads these "ROLES" metadata keys to decide access.
const rolesOf = (handler: keyof UserController) =>
  Reflect.getMetadata('ROLES', UserController.prototype[handler]) as string[] | undefined;

describe('UserController route protection', () => {
  it('GET /user/all is ADMIN only', () => {
    expect(rolesOf('findAll')).toEqual(['ADMIN']);
  });

  it('GET /user/:id has no role restriction (any signed-in user)', () => {
    expect(rolesOf('findOne')).toBeUndefined();
  });
});
