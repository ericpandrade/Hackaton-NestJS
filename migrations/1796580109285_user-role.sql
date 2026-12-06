-- Up Migration

-- Matches the `role` additional field in src/lib/auth/auth.ts. Better Auth fills the
-- default on sign-up; the column default covers rows created any other way.
CREATE TYPE "user_role" AS ENUM ('PARTICIPANT', 'ADMIN');

ALTER TABLE "user" ADD COLUMN "role" "user_role" NOT NULL DEFAULT 'PARTICIPANT';

-- Down Migration

ALTER TABLE "user" DROP COLUMN "role";

DROP TYPE "user_role";
