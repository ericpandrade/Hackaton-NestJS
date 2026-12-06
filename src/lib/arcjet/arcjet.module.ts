import { ArcjetGuard, ArcjetModule } from '@arcjet/nest';
import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { buildArcjetRules, type ArcjetRuleMode } from './arcjet.rules.js';

const RULE_MODES: readonly ArcjetRuleMode[] = ['LIVE', 'DRY_RUN'];

@Global()
@Module({
  imports: [
    ArcjetModule.forRootAsync({
      isGlobal: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const mode = config.get<string>('ARCJET_MODE', 'DRY_RUN');
        if (!RULE_MODES.includes(mode as ArcjetRuleMode)) {
          throw new Error(`ARCJET_MODE must be LIVE or DRY_RUN, got "${mode}"`);
        }
        return {
          key: config.getOrThrow<string>('ARCJET_KEY'),
          rules: buildArcjetRules(mode as ArcjetRuleMode),
        };
      },
    }),
  ],
  // forRoot() only builds the Arcjet client; the rules run through ArcjetGuard,
  // so register it globally to evaluate Shield and rate limiting on every route.
  providers: [{ provide: APP_GUARD, useClass: ArcjetGuard }],
})
export class ArcjetConfigModule {}
