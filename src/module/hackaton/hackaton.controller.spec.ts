import type { UserSession } from '@thallesp/nestjs-better-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RESPONSE_MESSAGE_KEY } from '../../common/decorators/response-message.decorator.js';
import { HackatonController } from './hackaton.controller.js';
import type { CreateHackatonDto, UpdateHackatonDto } from './hackaton.schema.js';
import type { HackatonService } from './hackaton.service.js';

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

describe('HackatonController response messages', () => {
  // The messages are part of the API contract: clients read them from the envelope.
  it.each([
    ['create', 'Hackaton created'],
    ['findAll', 'Hackatons retrieved'],
    ['findOne', 'Hackaton retrieved'],
    ['update', 'Hackaton updated'],
    ['remove', 'Hackaton deleted'],
    ['join', 'Joined hackaton'],
    ['findParticipants', 'Participants retrieved'],
  ] as const)('%s answers "%s"', (handler, message) => {
    expect(meta(RESPONSE_MESSAGE_KEY, handler)).toBe(message);
  });
});

describe('HackatonController', () => {
  const service = {
    create: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    join: vi.fn(),
    findParticipants: vi.fn(),
  };
  const controller = new HackatonController(service as unknown as HackatonService);
  const session = { user: { id: 'user-1' } } as UserSession;
  const id = '5b1a3c0e-6d1f-4c3b-9a55-0d3c2f4e8a11';

  beforeEach(() => {
    for (const mock of Object.values(service)) mock.mockReset();
  });

  it('create records the signed-in user as the author', async () => {
    const dto = {
      name: 'Hack',
      startDate: new Date(),
      endDate: new Date(),
      isActive: true,
    } as CreateHackatonDto;
    service.create.mockResolvedValue({ id });

    await expect(controller.create(session, dto)).resolves.toEqual({ id });
    expect(service.create).toHaveBeenCalledWith('user-1', dto);
  });

  it('findAll and findOne return what the service returns', async () => {
    service.findAll.mockResolvedValue([{ id }]);
    service.findOne.mockResolvedValue({ id });

    await expect(controller.findAll()).resolves.toEqual([{ id }]);
    await expect(controller.findOne(id)).resolves.toEqual({ id });
    expect(service.findOne).toHaveBeenCalledWith(id);
  });

  it('update passes the id and the validated changes', async () => {
    const changes = { name: 'Renamed' } as UpdateHackatonDto;
    service.update.mockResolvedValue({ id, name: 'Renamed' });

    await controller.update(id, changes);
    expect(service.update).toHaveBeenCalledWith(id, changes);
  });

  it('remove passes the id', async () => {
    service.remove.mockResolvedValue(undefined);

    await expect(controller.remove(id)).resolves.toBeUndefined();
    expect(service.remove).toHaveBeenCalledWith(id);
  });

  it('join uses the hackaton from the URL and the user from the session, never from the body', async () => {
    service.join.mockResolvedValue({ hackatonId: id, userId: 'user-1' });

    await controller.join(session, id);
    expect(service.join).toHaveBeenCalledWith(id, 'user-1');
  });

  it('findParticipants passes the hackaton id', async () => {
    service.findParticipants.mockResolvedValue([]);

    await expect(controller.findParticipants(id)).resolves.toEqual([]);
    expect(service.findParticipants).toHaveBeenCalledWith(id);
  });
});
