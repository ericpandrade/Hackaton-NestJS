import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from './user.entity.js';
import { UserService } from './user.service.js';

const user = {
  id: 'u1',
  name: 'Ana',
  email: 'ana@test.dev',
  emailVerified: false,
  image: null,
  role: 'PARTICIPANT',
  createdAt: new Date('2026-12-06T00:00:00Z'),
  updatedAt: new Date('2026-12-06T00:00:00Z'),
} satisfies User;

describe('UserService', () => {
  const find = vi.fn();
  const findOneBy = vi.fn();
  let service: UserService;

  beforeEach(() => {
    find.mockReset();
    findOneBy.mockReset();
    service = new UserService({ find, findOneBy } as unknown as Repository<User>);
  });

  it('findAll returns every user, oldest first', async () => {
    find.mockResolvedValue([user]);
    await expect(service.findAll()).resolves.toEqual([user]);
    expect(find).toHaveBeenCalledWith({ order: { createdAt: 'ASC' } });
  });

  it('findOne looks the user up by id', async () => {
    findOneBy.mockResolvedValue(user);
    await expect(service.findOne('u1')).resolves.toEqual(user);
    expect(findOneBy).toHaveBeenCalledWith({ id: 'u1' });
  });

  it('findOne throws NotFoundException when no user has that id', async () => {
    findOneBy.mockResolvedValue(null);
    await expect(service.findOne('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});
