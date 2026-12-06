import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { ArcjetConfigModule } from './lib/arcjet/arcjet.module.js';
import { auth } from './lib/auth/auth.js';
import { AppCacheModule } from './lib/cache/cache.module.js';
import { DatabaseModule } from './lib/database/database.module.js';
import { HackatonModule } from './module/hackaton/hackaton.module.js';
import { UserModule } from './module/user/user.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ArcjetConfigModule,
    DatabaseModule,
    AppCacheModule,
    // The package's own CORS (from trustedOrigins) omits PATCH; CORS is set up in main.ts instead.
    AuthModule.forRoot({ auth, disableTrustedOriginsCors: true }),
    UserModule,
    HackatonModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Validates any @Body/@Param/@Query that declares a schema, e.g. @Body({ schema }).
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    // Every error leaves in the same { statusCode, message, data } envelope as a success.
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
