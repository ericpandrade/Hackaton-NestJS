import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { USER_ROLES, type UserRole } from '../../lib/auth/user-roles.js';

/**
 * Maps the "user" table that Better Auth owns. Better Auth creates and updates these rows
 * (sign-up, sessions); the app only reads them, so do not save() users from here.
 */
@Entity({ name: 'user' })
export class User {
  @PrimaryColumn({ type: 'text' })
  id: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', unique: true })
  email: string;

  @Column({ type: 'boolean', default: false })
  emailVerified: boolean;

  @Column({ type: 'text', nullable: true })
  image: string | null;

  // Postgres enum "user_role", created by the user-role migration.
  @Column({ type: 'enum', enum: USER_ROLES, enumName: 'user_role', default: 'PARTICIPANT' })
  role: UserRole;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
