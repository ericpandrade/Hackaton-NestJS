import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { AllowAnonymous, Roles, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';
import {
  type CreateHackatonDto,
  createHackatonSchema,
  hackatonIdSchema,
  type UpdateHackatonDto,
  updateHackatonSchema,
} from './hackaton.schema.js';
import type { HackatonParticipant } from './hackaton-participant.entity.js';
import type { Hackaton } from './hackaton.entity.js';
import { type HackatonParticipantDetail, HackatonService } from './hackaton.service.js';

// Routes need a session unless marked @AllowAnonymous(): AuthModule registers its AuthGuard globally.
@Controller('hackaton')
export class HackatonController {
  constructor(private readonly hackatonService: HackatonService) {}

  @Post()
  @Roles(['ADMIN'])
  @ResponseMessage('Hackaton created')
  create(
    @Session() session: UserSession,
    @Body({ schema: createHackatonSchema }) dto: CreateHackatonDto,
  ): Promise<Hackaton> {
    return this.hackatonService.create(session.user.id, dto);
  }

  @Get()
  @AllowAnonymous()
  @ResponseMessage('Hackatons retrieved')
  findAll(): Promise<Hackaton[]> {
    return this.hackatonService.findAll();
  }

  @Get(':id')
  @AllowAnonymous()
  @ResponseMessage('Hackaton retrieved')
  findOne(@Param('id', { schema: hackatonIdSchema }) id: string): Promise<Hackaton> {
    return this.hackatonService.findOne(id);
  }

  @Patch(':id')
  @Roles(['ADMIN'])
  @ResponseMessage('Hackaton updated')
  update(
    @Param('id', { schema: hackatonIdSchema }) id: string,
    @Body({ schema: updateHackatonSchema }) dto: UpdateHackatonDto,
  ): Promise<Hackaton> {
    return this.hackatonService.update(id, dto);
  }

  @Delete(':id')
  @Roles(['ADMIN'])
  @ResponseMessage('Hackaton deleted')
  remove(@Param('id', { schema: hackatonIdSchema }) id: string): Promise<void> {
    return this.hackatonService.remove(id);
  }

  @Post(':id/join')
  @Roles(['PARTICIPANT'])
  @ResponseMessage('Joined hackaton')
  join(
    @Session() session: UserSession,
    @Param('id', { schema: hackatonIdSchema }) id: string,
  ): Promise<HackatonParticipant> {
    return this.hackatonService.join(id, session.user.id);
  }

  @Get(':id/participants')
  @Roles(['ADMIN'])
  @ResponseMessage('Participants retrieved')
  findParticipants(
    @Param('id', { schema: hackatonIdSchema }) id: string,
  ): Promise<HackatonParticipantDetail[]> {
    return this.hackatonService.findParticipants(id);
  }
}
