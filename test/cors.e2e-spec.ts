import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTestApp, createTestApp } from './helpers/app.js';

describe('CORS (e2e)', () => {
  let app: INestApplication;
  const allowed = process.env.CORS_ALLOWED_ORIGIN!.split(',')[0]!.trim();
  const someHackaton = '/hackaton/00000000-0000-4000-8000-000000000000';

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('answers the preflight of an allowed origin, PATCH included', async () => {
    const response = await request(app.getHttpServer())
      .options(someHackaton)
      .set('Origin', allowed)
      .set('Access-Control-Request-Method', 'PATCH')
      .expect(204);

    expect(response.headers['access-control-allow-origin']).toBe(allowed);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers['access-control-allow-methods']).toContain('PATCH');
  });

  it('does not grant an origin that is not on the list', async () => {
    const response = await request(app.getHttpServer())
      .options(someHackaton)
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'PATCH');

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('adds the CORS headers to a normal response for an allowed origin', async () => {
    const response = await request(app.getHttpServer()).get('/hackaton').set('Origin', allowed).expect(200);

    expect(response.headers['access-control-allow-origin']).toBe(allowed);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });
});
