import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

/**
 * The TypeORM connection. Feature modules register their own entities with
 * TypeOrmModule.forFeature([...]); autoLoadEntities picks them up from there.
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('DATABASE_URL'),
        autoLoadEntities: true,
        // The schema is owned by the SQL migrations in /migrations (npm run db:migrate),
        // which also create the Better Auth tables. TypeORM must never alter it.
        synchronize: false,
      }),
    }),
  ],
})
export class DatabaseModule {}
