import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HackatonParticipant } from './hackaton-participant.entity.js';
import { HackatonController } from './hackaton.controller.js';
import { Hackaton } from './hackaton.entity.js';
import { HackatonService } from './hackaton.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Hackaton, HackatonParticipant])],
  controllers: [HackatonController],
  providers: [HackatonService],
})
export class HackatonModule {}
