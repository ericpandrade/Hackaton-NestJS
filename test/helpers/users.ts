import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dataSourceOf } from './app.js';

/** Better Auth rejects cookie-carrying auth requests that have no (or an untrusted) Origin. */
export const ORIGIN = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';

/** Every user and hackaton these tests create is tied to this e-mail pattern, for cleanup. */
const EMAIL_PREFIX = 'e2e-';
const EMAIL_DOMAIN = '@test.dev';

export interface TestUser {
  id: string;
  email: string;
  /** An HTTP client that keeps this user's session cookie. */
  agent: ReturnType<typeof request.agent>;
}

export async function signUp(
  app: INestApplication,
  label: string,
  extra: Record<string, unknown> = {},
): Promise<TestUser> {
  const email = `${EMAIL_PREFIX}${label}-${randomUUID()}${EMAIL_DOMAIN}`;
  const agent = request.agent(app.getHttpServer());
  const response = await agent
    .post('/api/auth/sign-up/email')
    .set('Origin', ORIGIN)
    .send({ name: `E2E ${label}`, email, password: 'a-long-test-password-123', ...extra })
    .expect(200);
  return { id: response.body.user.id as string, email, agent };
}

/** The only way to get an ADMIN: the API never lets a client choose its role. */
export async function signUpAdmin(app: INestApplication, label = 'admin'): Promise<TestUser> {
  const user = await signUp(app, label);
  await dataSourceOf(app).query(`UPDATE "user" SET role = 'ADMIN' WHERE id = $1`, [user.id]);
  return user;
}

/** Deletes everything the tests created (hackatons first: their author FK is RESTRICT). */
export async function cleanUp(app: INestApplication): Promise<void> {
  const like = `${EMAIL_PREFIX}%${EMAIL_DOMAIN}`;
  const db = dataSourceOf(app);
  await db.query(
    `DELETE FROM "hackaton" WHERE "authorId" IN (SELECT "id" FROM "user" WHERE "email" LIKE $1)`,
    [like],
  );
  await db.query(`DELETE FROM "user" WHERE "email" LIKE $1`, [like]);
}
