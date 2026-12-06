import { Controller, Get, Param } from '@nestjs/common';
import { Roles } from '@thallesp/nestjs-better-auth';
import type { User } from './user.entity.js';
import { UserService } from './user.service.js';

// Every route here already requires a session: AuthModule registers its AuthGuard globally.
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  // Declared before ':id' so "all" is not captured as an id.
  @Get('all')
  @Roles(['ADMIN'])
  findAll(): Promise<User[]> {
    return this.userService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<User> {
    return this.userService.findOne(id);
  }
}
