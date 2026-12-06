import { describe, expect, it, vi } from 'vitest';
import { UserController } from './user.controller.js';
import type { UserService } from './user.service.js';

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

describe('UserController', () => {
  const service = { findAll: vi.fn(), findOne: vi.fn() };
  const controller = new UserController(service as unknown as UserService);

  it('findAll returns the users from the service', async () => {
    service.findAll.mockResolvedValue([{ id: 'u1' }]);
    await expect(controller.findAll()).resolves.toEqual([{ id: 'u1' }]);
  });

  it('findOne looks the user up by the id in the URL', async () => {
    service.findOne.mockResolvedValue({ id: 'u1' });
    await expect(controller.findOne('u1')).resolves.toEqual({ id: 'u1' });
    expect(service.findOne).toHaveBeenCalledWith('u1');
  });
});
