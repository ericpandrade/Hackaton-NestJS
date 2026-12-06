import { CacheModule } from '@nestjs/cache-manager';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parseCacheTtl } from './cache-ttl.js';

/**
 * Global cache (cache-manager, in-memory store). Inject it with
 * `@Inject(CACHE_MANAGER) cache: Cache`. The store lives in this process only, so with
 * more than one instance each one has its own copy: swap in a shared store (Redis) first.
 *
 * CACHE_TTL_MS sets the default time to live, in milliseconds (60000 = 1 minute).
 */
@Global()
@Module({
  imports: [
    CacheModule.registerAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        ttl: parseCacheTtl(config.get<string>('CACHE_TTL_MS')),
      }),
    }),
  ],
})
export class AppCacheModule {}
