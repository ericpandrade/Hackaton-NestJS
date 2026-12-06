import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTestApp, createTestApp, dataSourceOf } from './helpers/app.js';
import { createHackaton } from './helpers/hackaton.js';
import { cleanUp, signUp, signUpAdmin, type TestUser } from './helpers/users.js';

describe('joining a hackaton (e2e)', () => {
  let app: INestApplication;
  let admin: TestUser;

  beforeAll(async () => {
    app = await createTestApp();
    await cleanUp(app);
    admin = await signUpAdmin(app);
  });

  afterAll(async () => {
    await cleanUp(app);
    await closeTestApp(app);
  });

  const countParticipants = async (hackatonId: string): Promise<number> => {
    const rows = await dataSourceOf(app).query<{ count: string }[]>(
      `SELECT count(*) FROM "hackatonParticipant" WHERE "hackatonId" = $1`,
      [hackatonId],
    );
    return Number(rows[0]!.count);
  };

  describe('rules', () => {
    it('lets a PARTICIPANT join an active hackaton and records when', async () => {
      const id = await createHackaton(admin);
      const participant = await signUp(app, 'joiner');
      const before = Date.now();

      const response = await participant.agent.post(`/hackaton/${id}/join`).expect(201);

      expect(response.body).toMatchObject({
        statusCode: 201,
        message: 'Joined hackaton',
        data: { hackatonId: id, userId: participant.id },
      });
      const joinedAt = new Date(response.body.data.joinedAt as string).getTime();
      expect(joinedAt).toBeGreaterThanOrEqual(before - 5_000);
      expect(joinedAt).toBeLessThanOrEqual(Date.now() + 5_000);
    });

    it('answers 409 when the same user joins twice, and keeps a single row', async () => {
      const id = await createHackaton(admin);
      const participant = await signUp(app, 'twice');
      await participant.agent.post(`/hackaton/${id}/join`).expect(201);

      const response = await participant.agent.post(`/hackaton/${id}/join`).expect(409);
      expect(response.body).toEqual({
        statusCode: 409,
        message: 'You already joined this hackaton',
        data: null,
      });
      expect(await countParticipants(id)).toBe(1);
    });

    it('refuses an inactive hackaton', async () => {
      const id = await createHackaton(admin, { isActive: false });
      const participant = await signUp(app, 'inactive');

      const response = await participant.agent.post(`/hackaton/${id}/join`).expect(400);
      expect(response.body.message).toBe('This hackaton is not active');
      expect(await countParticipants(id)).toBe(0);
    });

    it('answers 404 for a hackaton that does not exist', async () => {
      const participant = await signUp(app, 'ghost');
      await participant.agent.post('/hackaton/00000000-0000-4000-8000-000000000000/join').expect(404);
    });

    it('forbids an ADMIN (only PARTICIPANT users join)', async () => {
      const id = await createHackaton(admin);
      await admin.agent.post(`/hackaton/${id}/join`).expect(403);
    });

    it('needs a session', async () => {
      const id = await createHackaton(admin);
      await request(app.getHttpServer()).post(`/hackaton/${id}/join`).expect(401);
    });
  });

  describe('participants (ADMIN only)', () => {
    it('lists who joined, with name, e-mail and when', async () => {
      const id = await createHackaton(admin);
      const first = await signUp(app, 'first');
      const second = await signUp(app, 'second');
      await first.agent.post(`/hackaton/${id}/join`).expect(201);
      await second.agent.post(`/hackaton/${id}/join`).expect(201);

      const response = await admin.agent.get(`/hackaton/${id}/participants`).expect(200);

      const list = response.body.data as { userId: string; name: string; email: string; joinedAt: string }[];
      expect(list.map((p) => p.userId)).toEqual([first.id, second.id]); // oldest first
      expect(list[0]).toMatchObject({ name: 'E2E first', email: first.email });
      expect(list[0]!.joinedAt).toEqual(expect.any(String));
      // Only public fields: never the whole user row.
      expect(Object.keys(list[0]!).sort()).toEqual(['email', 'id', 'joinedAt', 'name', 'userId']);
    });

    it('forbids a PARTICIPANT and answers 404 for an unknown hackaton', async () => {
      const id = await createHackaton(admin);
      const participant = await signUp(app, 'nosy');
      await participant.agent.get(`/hackaton/${id}/participants`).expect(403);
      await admin.agent.get('/hackaton/00000000-0000-4000-8000-000000000000/participants').expect(404);
    });

    it('is cleaned up with the hackaton (ON DELETE CASCADE)', async () => {
      const id = await createHackaton(admin);
      const participant = await signUp(app, 'cascade');
      await participant.agent.post(`/hackaton/${id}/join`).expect(201);
      expect(await countParticipants(id)).toBe(1);

      await admin.agent.delete(`/hackaton/${id}`).expect(200);

      expect(await countParticipants(id)).toBe(0);
    });
  });

  // join() runs in one transaction that locks the hackaton row (SELECT ... FOR SHARE).
  describe('atomicity under concurrency', () => {
    it('lets exactly one of many simultaneous joins by the same user win', async () => {
      const id = await createHackaton(admin);
      const participant = await signUp(app, 'clicker');

      const responses = await Promise.all(
        Array.from({ length: 10 }, () => participant.agent.post(`/hackaton/${id}/join`)),
      );

      const statuses = responses.map((r) => r.status).sort((a, b) => a - b);
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(9);
      expect(await countParticipants(id)).toBe(1);
    });

    it('does not make different users wait for each other', async () => {
      const id = await createHackaton(admin);
      const users = await Promise.all(
        Array.from({ length: 5 }, (_, i) => signUp(app, `crowd-${i}`)),
      );

      const responses = await Promise.all(
        users.map((user) => user.agent.post(`/hackaton/${id}/join`)),
      );

      expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      expect(await countParticipants(id)).toBe(5);
    });

    it('waits for a concurrent change to the hackaton instead of racing it', async () => {
      const id = await createHackaton(admin);
      const participant = await signUp(app, 'raced');

      // An admin starts closing the hackaton: the row is updated but not committed yet.
      const runner = dataSourceOf(app).createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await runner.query(`UPDATE "hackaton" SET "isActive" = false WHERE "id" = $1`, [id]);

        // The join cannot lock the row, so it has to wait: it must NOT answer yet.
        let answered = false;
        const joining = participant.agent
          .post(`/hackaton/${id}/join`)
          .then((response) => {
            answered = true;
            return response;
          });
        await sleep(600);
        expect(answered).toBe(false);

        await runner.commitTransaction();

        // Once the admin's change is committed, the join sees it and is refused:
        // nobody is added to a hackaton that was closed a moment before.
        const response = await joining;
        expect(response.status).toBe(400);
        expect(response.body.message).toBe('This hackaton is not active');
      } finally {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.release();
      }
      expect(await countParticipants(id)).toBe(0);
    });

    it('leaves nothing behind when the join fails (rollback)', async () => {
      const id = await createHackaton(admin);
      const participant = await signUp(app, 'rollback');
      await participant.agent.post(`/hackaton/${id}/join`).expect(201);

      await participant.agent.post(`/hackaton/${id}/join`).expect(409);

      // The failed attempt did not add, change or remove anything.
      expect(await countParticipants(id)).toBe(1);
    });
  });
});
