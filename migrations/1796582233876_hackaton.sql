-- Up Migration

-- Same naming style as the Better Auth tables: camelCase, quoted. gen_random_uuid() is built in.
CREATE TABLE "hackaton" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" text NOT NULL,
  "description" text,
  "startDate" timestamptz NOT NULL,
  "endDate" timestamptz NOT NULL,
  "isActive" boolean NOT NULL DEFAULT true,
  -- RESTRICT: a user who authored hackatons cannot be deleted by accident.
  "authorId" text NOT NULL REFERENCES "user" ("id") ON DELETE RESTRICT,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "hackaton_dates_check" CHECK ("endDate" > "startDate")
);

CREATE INDEX "hackaton_authorId_idx" ON "hackaton" ("authorId");

-- Who joined which hackaton, and when ("joinedAt").
CREATE TABLE "hackatonParticipant" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hackatonId" uuid NOT NULL REFERENCES "hackaton" ("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "joinedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "hackatonParticipant_hackatonId_userId_key" UNIQUE ("hackatonId", "userId")
);

-- The unique constraint already indexes lookups by hackatonId; this one covers "hackatons of a user".
CREATE INDEX "hackatonParticipant_userId_idx" ON "hackatonParticipant" ("userId");

-- Down Migration

DROP TABLE "hackatonParticipant";
DROP TABLE "hackaton";
