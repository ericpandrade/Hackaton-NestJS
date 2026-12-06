import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { HackatonParticipant } from './hackaton-participant.entity.js';
import { Hackaton } from './hackaton.entity.js';
import type { CreateHackatonDto, UpdateHackatonDto } from './hackaton.schema.js';

/** One row of "who joined this hackaton": the participation plus the user's public fields. */
export interface HackatonParticipantDetail {
  id: string;
  userId: string;
  name: string;
  email: string;
  joinedAt: Date;
}

export const HACKATON_CACHE_KEYS = {
  all: 'hackaton:all',
  one: (id: string) => `hackaton:${id}`,
} as const;

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code === UNIQUE_VIOLATION
  );
}

@Injectable()
export class HackatonService {
  constructor(
    @InjectRepository(Hackaton) private readonly hackatons: Repository<Hackaton>,
    @InjectRepository(HackatonParticipant)
    private readonly participants: Repository<HackatonParticipant>,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  async create(authorId: string, dto: CreateHackatonDto): Promise<Hackaton> {
    const hackaton = await this.hackatons.save(
      this.hackatons.create({ ...dto, description: dto.description ?? null, authorId }),
    );
    await this.invalidate();
    return hackaton;
  }

  /** Public browse. Cached: callers must not mutate the returned list or hackatons. */
  findAll(): Promise<Hackaton[]> {
    return this.cache.wrap(HACKATON_CACHE_KEYS.all, () =>
      this.hackatons.find({ order: { startDate: 'DESC' } }),
    );
  }

  /** Public browse. Cached per id; a missing hackaton throws and is never cached. */
  findOne(id: string): Promise<Hackaton> {
    return this.cache.wrap(HACKATON_CACHE_KEYS.one(id), () => this.getOrFail(id));
  }

  async update(id: string, dto: UpdateHackatonDto): Promise<Hackaton> {
    const current = await this.getOrFail(id);

    // The schema only compares dates sent together; check the result against what is stored.
    const startDate = dto.startDate ?? current.startDate;
    const endDate = dto.endDate ?? current.endDate;
    if (endDate <= startDate) throw new BadRequestException('endDate must be after startDate');

    // update() skips fields that were not sent and refreshes updatedAt.
    await this.hackatons.update(id, dto);
    await this.invalidate(id);
    return this.getOrFail(id);
  }

  async remove(id: string): Promise<void> {
    const { affected } = await this.hackatons.delete(id);
    if (!affected) throw new NotFoundException(`Hackaton ${id} not found`);
    await this.invalidate(id);
  }

  /** Records that a user joined an active hackaton. A user can join a hackaton only once. */
  async join(hackatonId: string, userId: string): Promise<HackatonParticipant> {
    // Reads the database, not the cache: a hackaton deactivated a moment ago must not accept joins.
    const hackaton = await this.getOrFail(hackatonId);
    if (!hackaton.isActive) throw new BadRequestException('This hackaton is not active');

    try {
      return await this.participants.save(this.participants.create({ hackatonId, userId }));
    } catch (error) {
      // The unique (hackatonId, userId) constraint is the source of truth, so a double
      // click or two parallel requests still end up with one row and a clean 409.
      if (isUniqueViolation(error)) {
        throw new ConflictException('You already joined this hackaton');
      }
      throw error;
    }
  }

  async findParticipants(hackatonId: string): Promise<HackatonParticipantDetail[]> {
    await this.getOrFail(hackatonId);

    const participants = await this.participants.find({
      where: { hackatonId },
      relations: { user: true },
      // Only what the admin list needs; never the whole user row.
      select: {
        id: true,
        userId: true,
        joinedAt: true,
        user: { id: true, name: true, email: true },
      },
      order: { joinedAt: 'ASC' },
    });

    return participants.map(({ id, userId, joinedAt, user }) => ({
      id,
      userId,
      name: user.name,
      email: user.email,
      joinedAt,
    }));
  }

  /** Uncached read, for anything that decides something based on the current row. */
  private async getOrFail(id: string): Promise<Hackaton> {
    const hackaton = await this.hackatons.findOneBy({ id });
    if (!hackaton) throw new NotFoundException(`Hackaton ${id} not found`);
    return hackaton;
  }

  /** Drops the cached list, and the cached hackaton when an id is given. */
  private async invalidate(id?: string): Promise<void> {
    const keys: string[] = [HACKATON_CACHE_KEYS.all];
    if (id) keys.push(HACKATON_CACHE_KEYS.one(id));
    await this.cache.mdel(keys);
  }
}
