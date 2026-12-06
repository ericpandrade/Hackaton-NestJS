// Runs before every e2e test file, before the app (and its .env loading) is imported.

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'The e2e suite needs DATABASE_URL pointing to a dedicated e2e database (already migrated).\n' +
      'It is never read from .env, so it cannot hit your development data by accident.\n' +
      'Example: DATABASE_URL=postgresql://username:password@localhost:5432/jsm-hackaton-e2e npm run test:e2e',
  );
}

// The suite creates and deletes users and hackatons: refuse anything that is not a test database.
const databaseName = new URL(databaseUrl).pathname.slice(1);
if (!/e2e|test/i.test(databaseName)) {
  throw new Error(
    `Refusing to run the e2e suite against the database "${databaseName}": ` +
      'its name must contain "e2e" or "test".',
  );
}

// Fixed values, so the result does not depend on a developer's .env (which only fills unset
// variables). The Arcjet key is a placeholder: its guard is replaced in the tests.
process.env.BETTER_AUTH_SECRET ??= 'e2e-only-secret-0123456789abcdef0123456789abcdef';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.CORS_ALLOWED_ORIGIN ??= 'http://localhost:5173';
process.env.CACHE_TTL_MS ??= '60000';
process.env.ARCJET_KEY ??= 'ajkey_e2e_placeholder';
process.env.ARCJET_MODE ??= 'DRY_RUN';
