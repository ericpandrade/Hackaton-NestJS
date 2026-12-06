import type { Cache } from '@nestjs/cache-manager';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { createCache } from 'cache-manager';
import { QueryFailedError, type Repository } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HackatonParticipant } from './hackaton-participant.entity.js';
import type { Hackaton } from './hackaton.entity.js';
import { HackatonService } from './hackaton.service.js';

// A plain row (no `author` relation loaded), the way the repository returns it without joins.
const hackaton: Omit<Hackaton, 'author'> = {
  id: 'h1',
  name: 'Hack 2026',
  description: null,
  startDate: new Date('2026-12-10T09:00:00Z'),
  endDate: new Date('2026-12-12T18:00:00Z'),
  isActive: true,
  authorId: 'admin-1',
  createdAt: new Date('2026-12-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z'),
};

const uniqueViolation = new QueryFailedError(
  'INSERT',
  [],
  Object.assign(new Error('duplicate key value'), { code: '23505' }),
);

describe('HackatonService', () => {
  const hackatons = {
    create: vi.fn(),
    save: vi.fn(),
    find: vi.fn(),
    findOneBy: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const participants = { create: vi.fn(), save: vi.fn(), find: vi.fn() };
  let cache: Cache;
  let service: HackatonService;

  beforeEach(() => {
    for (const mock of [...Object.values(hackatons), ...Object.values(participants)]) {
      mock.mockReset();
    }
    // create() just builds the entity from the plain object, like the real repository.
    hackatons.create.mockImplementation((data: object) => data);
    participants.create.mockImplementation((data: object) => data);
    // A real in-memory cache (what the app uses), fresh for every test.
    cache = createCache() as Cache;
    service = new HackatonService(
      hackatons as unknown as Repository<Hackaton>,
      participants as unknown as Repository<HackatonParticipant>,
      cache,
    );
  });

  describe('create', () => {
    it('stores the author passed by the caller and null for a missing description', async () => {
      hackatons.save.mockImplementation((entity: object) => Promise.resolve(entity));
      const created = await service.create('admin-1', {
        name: 'Hack 2026',
        startDate: hackaton.startDate,
        endDate: hackaton.endDate,
        isActive: true,
      });
      expect(created).toMatchObject({ name: 'Hack 2026', authorId: 'admin-1', description: null });
    });
  });

  describe('findAll', () => {
    it('lists the latest hackatons first', async () => {
      hackatons.find.mockResolvedValue([hackaton]);
      await expect(service.findAll()).resolves.toEqual([hackaton]);
      expect(hackatons.find).toHaveBeenCalledWith({ order: { startDate: 'DESC' } });
    });
  });

  describe('findOne', () => {
    it('throws NotFoundException when the hackaton does not exist', async () => {
      hackatons.findOneBy.mockResolvedValue(null);
      await expect(service.findOne('missing')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('update', () => {
    it('updates only what was sent and returns the stored hackaton', async () => {
      const updated = { ...hackaton, isActive: false };
      hackatons.findOneBy.mockResolvedValueOnce(hackaton).mockResolvedValueOnce(updated);
      await expect(service.update('h1', { isActive: false })).resolves.toEqual(updated);
      expect(hackatons.update).toHaveBeenCalledWith('h1', { isActive: false });
    });

    it('rejects an end date before the stored start date', async () => {
      hackatons.findOneBy.mockResolvedValueOnce(hackaton);
      await expect(
        service.update('h1', { endDate: new Date('2026-12-01T00:00:00Z') }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(hackatons.update).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for an unknown hackaton', async () => {
      hackatons.findOneBy.mockResolvedValueOnce(null);
      await expect(service.update('missing', { name: 'x' })).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('remove', () => {
    it('throws NotFoundException when nothing was deleted', async () => {
      hackatons.delete.mockResolvedValue({ affected: 0 });
      await expect(service.remove('missing')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('resolves when a row was deleted', async () => {
      hackatons.delete.mockResolvedValue({ affected: 1 });
      await expect(service.remove('h1')).resolves.toBeUndefined();
    });
  });

  describe('join', () => {
    const participant = { id: 'p1', hackatonId: 'h1', userId: 'u1', joinedAt: new Date() };

    it('returns the participation record, with its joinedAt', async () => {
      hackatons.findOneBy.mockResolvedValue(hackaton);
      participants.save.mockResolvedValue(participant);
      await expect(service.join('h1', 'u1')).resolves.toEqual(participant);
      expect(participants.create).toHaveBeenCalledWith({ hackatonId: 'h1', userId: 'u1' });
    });

    it('throws ConflictException when the user already joined', async () => {
      hackatons.findOneBy.mockResolvedValue(hackaton);
      participants.save.mockRejectedValue(uniqueViolation);
      await expect(service.join('h1', 'u1')).rejects.toBeInstanceOf(ConflictException);
    });

    it('rethrows unexpected database errors', async () => {
      const failure = new QueryFailedError(
        'INSERT',
        [],
        Object.assign(new Error('connection lost'), { code: '08006' }),
      );
      hackatons.findOneBy.mockResolvedValue(hackaton);
      participants.save.mockRejectedValue(failure);
      await expect(service.join('h1', 'u1')).rejects.toBe(failure);
    });

    it('throws NotFoundException when the hackaton does not exist', async () => {
      hackatons.findOneBy.mockResolvedValue(null);
      await expect(service.join('missing', 'u1')).rejects.toBeInstanceOf(NotFoundException);
      expect(participants.save).not.toHaveBeenCalled();
    });

    it('throws BadRequestException when the hackaton is not active', async () => {
      hackatons.findOneBy.mockResolvedValue({ ...hackaton, isActive: false });
      await expect(service.join('h1', 'u1')).rejects.toBeInstanceOf(BadRequestException);
      expect(participants.save).not.toHaveBeenCalled();
    });
  });

  describe('caching', () => {
    it('serves the public list from the cache after the first read', async () => {
      hackatons.find.mockResolvedValue([hackaton]);
      await service.findAll();
      await expect(service.findAll()).resolves.toEqual([hackaton]);
      expect(hackatons.find).toHaveBeenCalledOnce();
    });

    it('caches each hackaton by id', async () => {
      hackatons.findOneBy.mockResolvedValue(hackaton);
      await service.findOne('h1');
      await service.findOne('h1');
      expect(hackatons.findOneBy).toHaveBeenCalledOnce();
      await service.findOne('h2');
      expect(hackatons.findOneBy).toHaveBeenCalledTimes(2);
    });

    it('does not cache a missing hackaton', async () => {
      hackatons.findOneBy.mockResolvedValueOnce(null).mockResolvedValueOnce(hackaton);
      await expect(service.findOne('h1')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.findOne('h1')).resolves.toEqual(hackaton);
    });

    it('create drops the cached list', async () => {
      hackatons.find.mockResolvedValue([hackaton]);
      hackatons.save.mockImplementation((entity: object) => Promise.resolve(entity));
      await service.findAll();
      await service.create('admin-1', {
        name: 'New',
        startDate: hackaton.startDate,
        endDate: hackaton.endDate,
        isActive: true,
      });
      await service.findAll();
      expect(hackatons.find).toHaveBeenCalledTimes(2);
    });

    it('update drops the cached list and the cached hackaton, and returns fresh data', async () => {
      const renamed = { ...hackaton, name: 'Renamed' };
      hackatons.find.mockResolvedValue([hackaton]);
      hackatons.findOneBy.mockResolvedValue(hackaton);
      await service.findAll();
      await service.findOne('h1');

      hackatons.findOneBy.mockResolvedValue(renamed);
      await expect(service.update('h1', { name: 'Renamed' })).resolves.toEqual(renamed);

      await expect(service.findOne('h1')).resolves.toEqual(renamed);
      await service.findAll();
      expect(hackatons.find).toHaveBeenCalledTimes(2);
    });

    it('remove drops the cached list and the cached hackaton', async () => {
      hackatons.find.mockResolvedValue([hackaton]);
      hackatons.findOneBy.mockResolvedValue(hackaton);
      hackatons.delete.mockResolvedValue({ affected: 1 });
      await service.findAll();
      await service.findOne('h1');

      await service.remove('h1');

      hackatons.findOneBy.mockResolvedValue(null);
      await expect(service.findOne('h1')).rejects.toBeInstanceOf(NotFoundException);
      await service.findAll();
      expect(hackatons.find).toHaveBeenCalledTimes(2);
    });

    it('join checks the database, so a cached active hackaton cannot be joined once deactivated', async () => {
      hackatons.findOneBy.mockResolvedValue(hackaton);
      await service.findOne('h1'); // now cached as active

      hackatons.findOneBy.mockResolvedValue({ ...hackaton, isActive: false });
      await expect(service.join('h1', 'u1')).rejects.toBeInstanceOf(BadRequestException);
      expect(participants.save).not.toHaveBeenCalled();
    });

    it('update validates dates against the database, not a stale cached copy', async () => {
      hackatons.findOneBy.mockResolvedValue(hackaton);
      await service.findOne('h1'); // cached with the original dates

      const moved = { ...hackaton, startDate: new Date('2026-12-20T09:00:00Z') };
      hackatons.findOneBy.mockResolvedValue(moved);
      // 12-15 is after the cached start (12-10) but before the stored start (12-20).
      await expect(
        service.update('h1', { endDate: new Date('2026-12-15T00:00:00Z') }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(hackatons.update).not.toHaveBeenCalled();
    });
  });

  describe('findParticipants', () => {
    it('404s for an unknown hackaton before listing', async () => {
      hackatons.findOneBy.mockResolvedValue(null);
      await expect(service.findParticipants('missing')).rejects.toBeInstanceOf(NotFoundException);
      expect(participants.find).not.toHaveBeenCalled();
    });

    it('flattens each participation with the name and email of the user', async () => {
      const joinedAt = new Date('2026-12-06T18:00:00Z');
      hackatons.findOneBy.mockResolvedValue(hackaton);
      participants.find.mockResolvedValue([
        { id: 'p1', userId: 'u1', joinedAt, user: { id: 'u1', name: 'Ana', email: 'ana@test.dev' } },
      ]);
      await expect(service.findParticipants('h1')).resolves.toEqual([
        { id: 'p1', userId: 'u1', name: 'Ana', email: 'ana@test.dev', joinedAt },
      ]);
    });
  });
});
