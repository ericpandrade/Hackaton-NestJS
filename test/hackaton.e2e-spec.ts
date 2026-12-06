import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTestApp, createTestApp, dataSourceOf } from './helpers/app.js';
import { createHackaton, isoIn, validHackaton } from './helpers/hackaton.js';
import { cleanUp, signUp, signUpAdmin, type TestUser } from './helpers/users.js';

describe('hackatons (e2e)', () => {
  let app: INestApplication;
  let admin: TestUser;
  let participant: TestUser;

  beforeAll(async () => {
    app = await createTestApp();
    await cleanUp(app);
    admin = await signUpAdmin(app);
    participant = await signUp(app, 'participant');
  });

  afterAll(async () => {
    await cleanUp(app);
    await closeTestApp(app);
  });

  const anonymous = () => request(app.getHttpServer());

  describe('creating', () => {
    it('lets an ADMIN create one, answers 201 in the envelope and records the author', async () => {
      const response = await admin.agent.post('/hackaton').send(validHackaton()).expect(201);
      expect(response.body).toMatchObject({
        statusCode: 201,
        message: 'Hackaton created',
        data: { name: 'E2E Hackaton', isActive: true, authorId: admin.id },
      });
      expect(response.body.data.id).toEqual(expect.any(String));
    });

    it('forbids a PARTICIPANT', async () => {
      const response = await participant.agent.post('/hackaton').send(validHackaton()).expect(403);
      expect(response.body).toEqual({
        statusCode: 403,
        message: 'Insufficient permissions',
        data: null,
      });
    });

    it('rejects an anonymous caller', async () => {
      const response = await anonymous().post('/hackaton').send(validHackaton()).expect(401);
      expect(response.body).toEqual({ statusCode: 401, message: 'Unauthorized', data: null });
    });

    it('does not let the client choose the author', async () => {
      const response = await admin.agent
        .post('/hackaton')
        .send(validHackaton({ authorId: participant.id }))
        .expect(201);
      expect(response.body.data.authorId).toBe(admin.id);
    });
  });

  describe('validation errors use the envelope, with the details in data', () => {
    const rejected = async (body: Record<string, unknown>) => {
      const response = await admin.agent.post('/hackaton').send(body).expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, message: 'Validation failed' });
      return response.body.data as string[];
    };

    it('requires a name', async () => {
      const { name: _name, ...withoutName } = validHackaton();
      const errors = await rejected(withoutName);
      expect(errors.some((e) => e.startsWith('name'))).toBe(true);
    });

    it('requires the end date to be after the start date', async () => {
      const errors = await rejected(validHackaton({ startDate: isoIn(12), endDate: isoIn(10) }));
      expect(errors).toContain('endDate: endDate must be after startDate');
    });

    it('rejects a start date in the past', async () => {
      const errors = await rejected(validHackaton({ startDate: isoIn(-1) }));
      expect(errors).toContain('startDate: startDate must be a future date');
    });

    it('rejects an end date in the past', async () => {
      const errors = await rejected(validHackaton({ startDate: isoIn(-3), endDate: isoIn(-1) }));
      expect(errors).toContain('endDate: endDate must be a future date');
    });

    it('rejects dates without a time zone', async () => {
      await rejected(validHackaton({ startDate: '2099-01-01', endDate: '2099-01-02' }));
    });

    it('reports every problem at once', async () => {
      const errors = await rejected({ name: '', startDate: 'x', endDate: 'y' });
      expect(errors.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('browsing is public', () => {
    it('lists hackatons without a session', async () => {
      const id = await createHackaton(admin, { name: 'Listed' });
      const response = await anonymous().get('/hackaton').expect(200);
      expect(response.body).toMatchObject({ statusCode: 200, message: 'Hackatons retrieved' });
      const ids = (response.body.data as { id: string }[]).map((h) => h.id);
      expect(ids).toContain(id);
    });

    it('returns one hackaton without a session', async () => {
      const id = await createHackaton(admin, { name: 'Single' });
      const response = await anonymous().get(`/hackaton/${id}`).expect(200);
      expect(response.body).toMatchObject({
        message: 'Hackaton retrieved',
        data: { id, name: 'Single' },
      });
    });

    it('answers 404 in the envelope for an unknown id', async () => {
      const id = '00000000-0000-4000-8000-000000000000';
      const response = await anonymous().get(`/hackaton/${id}`).expect(404);
      expect(response.body).toEqual({
        statusCode: 404,
        message: `Hackaton ${id} not found`,
        data: null,
      });
    });

    it('rejects an id that is not a UUID', async () => {
      const response = await anonymous().get('/hackaton/not-a-uuid').expect(400);
      expect(response.body).toMatchObject({ message: 'Validation failed', data: ['Invalid UUID'] });
    });

    it('answers 404 in the envelope for a route that does not exist', async () => {
      const response = await anonymous().get('/nothing-here').expect(404);
      expect(response.body).toMatchObject({ statusCode: 404, data: null });
    });
  });

  describe('updating', () => {
    it('lets an ADMIN change only the fields sent', async () => {
      const id = await createHackaton(admin, { name: 'Before', description: 'keep me' });
      const response = await admin.agent.patch(`/hackaton/${id}`).send({ name: 'After' }).expect(200);
      expect(response.body).toMatchObject({
        message: 'Hackaton updated',
        data: { id, name: 'After', description: 'keep me' },
      });
    });

    it('clears the description with null', async () => {
      const id = await createHackaton(admin);
      const response = await admin.agent.patch(`/hackaton/${id}`).send({ description: null }).expect(200);
      expect(response.body.data.description).toBeNull();
    });

    it('deactivates a hackaton', async () => {
      const id = await createHackaton(admin);
      const response = await admin.agent.patch(`/hackaton/${id}`).send({ isActive: false }).expect(200);
      expect(response.body.data.isActive).toBe(false);
    });

    it('forbids a PARTICIPANT', async () => {
      const id = await createHackaton(admin);
      await participant.agent.patch(`/hackaton/${id}`).send({ name: 'hacked' }).expect(403);
    });

    it('rejects an empty body', async () => {
      const id = await createHackaton(admin);
      const response = await admin.agent.patch(`/hackaton/${id}`).send({}).expect(400);
      expect(response.body.data).toContain('Send at least one field to update');
    });

    it('rejects an end date before the stored start date', async () => {
      const id = await createHackaton(admin, { startDate: isoIn(10), endDate: isoIn(12) });
      const response = await admin.agent
        .patch(`/hackaton/${id}`)
        .send({ endDate: isoIn(5) }) // in the future, but before the stored start
        .expect(400);
      expect(response.body).toEqual({
        statusCode: 400,
        message: 'endDate must be after startDate',
        data: null,
      });
    });

    it('rejects a new date in the past', async () => {
      const id = await createHackaton(admin);
      await admin.agent.patch(`/hackaton/${id}`).send({ startDate: isoIn(-1) }).expect(400);
    });

    it('lets an ongoing hackaton be renamed without re-sending dates', async () => {
      // Created in the future, then moved to the past directly in the database.
      const id = await createHackaton(admin);
      await dataSourceOf(app).query(
        `UPDATE "hackaton" SET "startDate" = now() - interval '2 days', "endDate" = now() + interval '1 day' WHERE "id" = $1`,
        [id],
      );
      await admin.agent.patch(`/hackaton/${id}`).send({ name: 'Ongoing' }).expect(200);
    });

    it('answers 404 for an unknown id', async () => {
      await admin.agent
        .patch('/hackaton/00000000-0000-4000-8000-000000000000')
        .send({ name: 'x' })
        .expect(404);
    });
  });

  describe('deleting', () => {
    it('lets an ADMIN delete one; it is gone afterwards', async () => {
      const id = await createHackaton(admin);
      const response = await admin.agent.delete(`/hackaton/${id}`).expect(200);
      expect(response.body).toEqual({ statusCode: 200, message: 'Hackaton deleted', data: null });
      await anonymous().get(`/hackaton/${id}`).expect(404);
    });

    it('forbids a PARTICIPANT, and the hackaton stays', async () => {
      const id = await createHackaton(admin);
      await participant.agent.delete(`/hackaton/${id}`).expect(403);
      await anonymous().get(`/hackaton/${id}`).expect(200);
    });

    it('answers 404 for an unknown id', async () => {
      await admin.agent.delete('/hackaton/00000000-0000-4000-8000-000000000000').expect(404);
    });
  });

  describe('cache', () => {
    const nameOf = async (id: string) =>
      (await anonymous().get(`/hackaton/${id}`).expect(200)).body.data.name as string;

    it('serves public reads from the cache and drops it when the API changes the data', async () => {
      const id = await createHackaton(admin, { name: 'Cached' });
      expect(await nameOf(id)).toBe('Cached'); // fills the cache

      // A change made behind the API's back is not seen: the cached copy is served.
      await dataSourceOf(app).query(`UPDATE "hackaton" SET "name" = 'Changed in DB' WHERE "id" = $1`, [id]);
      expect(await nameOf(id)).toBe('Cached');

      // A change through the API invalidates the cache, so the next read is fresh.
      await admin.agent.patch(`/hackaton/${id}`).send({ isActive: true }).expect(200);
      expect(await nameOf(id)).toBe('Changed in DB');
    });

    it('drops the cached list when a hackaton is created and when it is deleted', async () => {
      await anonymous().get('/hackaton').expect(200); // fills the list cache
      const id = await createHackaton(admin, { name: 'Appears at once' });

      const idsAfterCreate = ((await anonymous().get('/hackaton').expect(200)).body.data as { id: string }[]).map((h) => h.id);
      expect(idsAfterCreate).toContain(id);

      await admin.agent.delete(`/hackaton/${id}`).expect(200);
      const idsAfterDelete = ((await anonymous().get('/hackaton').expect(200)).body.data as { id: string }[]).map((h) => h.id);
      expect(idsAfterDelete).not.toContain(id);
    });
  });
});
