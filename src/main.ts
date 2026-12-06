import { ConfigService } from '@nestjs/config';
import { NestFactory, Reflector } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';
import { parseCorsOrigins } from './lib/cors/cors-origins.js';

async function bootstrap() {
  // Required for Better Auth: it reads the raw request body itself.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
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

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
