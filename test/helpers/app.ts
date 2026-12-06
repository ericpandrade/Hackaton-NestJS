import type { INestApplication } from '@nestjs/common';
import { ArcjetGuard } from '@arcjet/nest';
import { Test } from '@nestjs/testing';
import type { Pool } from 'pg';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module.js';
import { setupApp } from '../../src/app.setup.js';
import { auth } from '../../src/lib/auth/auth.js';

/**
 * Boots the real application (every module, guard, pipe, filter and interceptor) against the
 * e2e database. Only Arcjet's guard is replaced: it calls an external service and rate
 * limits per IP, which has no place in a deterministic test.
 */
export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideGuard(ArcjetGuard)
    .useValue({ canActivate: () => true })
    .compile();

  // Same options and setup as main.ts: Better Auth needs the raw body.
  const app = moduleRef.createNestApplication({ bodyParser: false });
  setupApp(app);
  await app.init();
  return app;
}

export async function closeTestApp(app: INestApplication): Promise<void> {
  await app.close();
  // The Better Auth instance keeps its own Postgres pool; close it or the run never exits.
  await (auth.options.database as Pool).end();
}

export const dataSourceOf = (app: INestApplication): DataSource => app.get(DataSource);
