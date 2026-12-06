import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';
import { parseCorsOrigins } from './lib/cors/cors-origins.js';

/**
 * Everything the app needs beyond its modules. Shared by main.ts and the e2e tests, so the
 * tests exercise the same setup that production runs.
 *
 * The app must be created with `bodyParser: false`: Better Auth reads the raw request body.
 */
export function setupApp(app: INestApplication): void {
  app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));

  // Browsers may call this API only from the origins listed in CORS_ALLOWED_ORIGIN.
  // Unset means CORS stays off: cross-origin browser calls are blocked.
  const origins = parseCorsOrigins(app.get(ConfigService).get<string>('CORS_ALLOWED_ORIGIN'));
  if (origins.length > 0) {
    app.enableCors({
      origin: origins,
      credentials: true, // the Better Auth session is a cookie
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    });
  }
}
