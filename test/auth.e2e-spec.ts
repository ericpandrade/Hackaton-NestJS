import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTestApp, createTestApp } from './helpers/app.js';
import { cleanUp, ORIGIN, signUp, signUpAdmin } from './helpers/users.js';

describe('authentication and roles (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
    await cleanUp(app); // leftovers from a run that crashed
  });

  afterAll(async () => {
    await cleanUp(app);
    await closeTestApp(app);
  });

  describe('sign-up', () => {
    it('creates the user as a PARTICIPANT', async () => {
      const user = await signUp(app, 'default-role');
      const response = await user.agent.get('/user/' + user.id).expect(200);
      expect(response.body.data).toMatchObject({ id: user.id, role: 'PARTICIPANT' });
    });

    it('ignores a role sent by the client', async () => {
      const user = await signUp(app, 'wants-admin', { role: 'ADMIN' });
      const response = await user.agent.get('/user/' + user.id).expect(200);
      expect(response.body.data.role).toBe('PARTICIPANT');
    });

    it('signs the user in: the session cookie opens protected routes', async () => {
      const user = await signUp(app, 'session');
      await user.agent.get('/user/' + user.id).expect(200);
    });
  });

  describe('sign-in', () => {
    it('accepts the right password and refuses a wrong one', async () => {
      const user = await signUp(app, 'login');
      const credentials = { email: user.email, password: 'a-long-test-password-123' };

      await request(app.getHttpServer())
        .post('/api/auth/sign-in/email')
        .set('Origin', ORIGIN)
        .send(credentials)
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/auth/sign-in/email')
        .set('Origin', ORIGIN)
        .send({ ...credentials, password: 'definitely-wrong-password' })
        .expect(401);
    });
  });

  describe('Better Auth keeps its own response format', () => {
    it('does not wrap /api/auth/* in the { statusCode, message, data } envelope', async () => {
      const response = await request(app.getHttpServer()).get('/api/auth/get-session').expect(200);
      expect(response.body).toBeNull();
    });
  });

  describe('CSRF origin check', () => {
    it('rejects an auth request from an origin that is not trusted', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/auth/sign-in/email')
        .set('Origin', 'https://evil.example')
        .send({ email: 'nobody@test.dev', password: 'a-long-test-password-123' })
        .expect(403);
      expect(response.body.code).toBe('INVALID_ORIGIN');
    });

    it('accepts an origin listed in CORS_ALLOWED_ORIGIN', async () => {
      const trusted = process.env.CORS_ALLOWED_ORIGIN!.split(',')[0]!.trim();
      // Wrong credentials on purpose: getting a 401 (not a 403) proves the origin passed.
      await request(app.getHttpServer())
        .post('/api/auth/sign-in/email')
        .set('Origin', trusted)
        .send({ email: 'nobody@test.dev', password: 'a-long-test-password-123' })
        .expect(401);
    });
  });

  describe('role-based access to /user', () => {
    it('GET /user/all needs a session', async () => {
      await request(app.getHttpServer()).get('/user/all').expect(401);
    });

    it('GET /user/all is forbidden to a PARTICIPANT', async () => {
      const participant = await signUp(app, 'participant');
      const response = await participant.agent.get('/user/all').expect(403);
      expect(response.body).toEqual({
        statusCode: 403,
        message: 'Insufficient permissions',
        data: null,
      });
    });

    it('GET /user/all lists the users for an ADMIN', async () => {
      const admin = await signUpAdmin(app);
      const response = await admin.agent.get('/user/all').expect(200);
      expect(response.body).toMatchObject({ statusCode: 200, message: 'Success' });
      const emails = (response.body.data as { email: string }[]).map((u) => u.email);
      expect(emails).toContain(admin.email);
    });

    it('GET /user/:id returns 404 for an unknown id', async () => {
      const user = await signUp(app, 'lookup');
      const response = await user.agent.get('/user/does-not-exist').expect(404);
      expect(response.body).toMatchObject({ statusCode: 404, data: null });
    });
  });
});
