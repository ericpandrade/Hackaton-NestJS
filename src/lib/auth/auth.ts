import { existsSync } from 'node:fs';
import { betterAuth } from 'better-auth';
import { Pool } from 'pg';
import { parseCorsOrigins } from '../cors/cors-origins.js';
import { USER_ROLES, type UserRole } from './user-roles.js';

// `auth` is built when this module is imported, which happens before ConfigModule
// loads .env (AuthModule.forRoot({ auth }) needs the instance up front), so load it here.
if (existsSync('.env')) process.loadEnvFile();

export const auth = betterAuth({
  database: new Pool({ connectionString: process.env.DATABASE_URL }),
  emailAndPassword: { enabled: true },
  // Front-ends allowed to call the auth endpoints from a browser (CSRF origin check).
  // Same list as the CORS config in main.ts.
  trustedOrigins: parseCorsOrigins(process.env.CORS_ALLOWED_ORIGIN),
  user: {
    additionalFields: {
      role: {
        type: [...USER_ROLES],
        required: false,
        defaultValue: 'PARTICIPANT' satisfies UserRole,
        // input: false rejects `role` in sign-up and update-user payloads, so a role
        // can only be changed server-side (e.g. promoting someone to ADMIN in the DB).
        input: false,
      },
    },
  },
});
