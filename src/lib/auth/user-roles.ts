// Kept apart from auth.ts: importing auth.ts builds the Better Auth instance and a Postgres pool.
export const USER_ROLES = ['PARTICIPANT', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];
