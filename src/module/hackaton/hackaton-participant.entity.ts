import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  Unique,
} from 'typeorm';
import { User } from '../user/user.entity.js';
import { Hackaton } from './hackaton.entity.js';

/** Which user joined which hackaton, and when (joinedAt). */
@Entity({ name: 'hackatonParticipant' })
@Unique('hackatonParticipant_hackatonId_userId_key', ['hackatonId', 'userId'])
export class HackatonParticipant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  hackatonId: string;

  @ManyToOne(() => Hackaton, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hackatonId' })
  hackaton: Relation<Hackaton>;

  @Index('hackatonParticipant_userId_idx')
  @Column({ type: 'text' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @CreateDateColumn({ type: 'timestamptz' })
  joinedAt: Date;
}
