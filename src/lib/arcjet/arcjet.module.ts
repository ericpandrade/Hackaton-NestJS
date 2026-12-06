import { ArcjetGuard, ArcjetModule } from '@arcjet/nest';
import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { buildArcjetRules, parseArcjetMode } from './arcjet.rules.js';

@Global()
@Module({
  imports: [
    ArcjetModule.forRootAsync({
      isGlobal: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        key: config.getOrThrow<string>('ARCJET_KEY'),
        rules: buildArcjetRules(parseArcjetMode(config.get<string>('ARCJET_MODE'))),
      }),
    }),
  ],
  // forRoot() only builds the Arcjet client; the rules run through ArcjetGuard,
  // so register it globally to evaluate Shield and rate limiting on every route.
  providers: [{ provide: APP_GUARD, useClass: ArcjetGuard }],
})
export class ArcjetConfigModule {}
