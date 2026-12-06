import type { TestUser } from './users.js';

const DAY = 24 * 60 * 60 * 1000;

/** An ISO 8601 date-time `days` from now, as the API requires (with a time zone). */
export const isoIn = (days: number): string => new Date(Date.now() + days * DAY).toISOString();

export const validHackaton = (overrides: Record<string, unknown> = {}) => ({
  name: 'E2E Hackaton',
  description: 'Created by the e2e suite',
  startDate: isoIn(10),
  endDate: isoIn(12),
  ...overrides,
});

/** Creates a hackaton as the given admin and returns its id. */
export async function createHackaton(
  admin: TestUser,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const response = await admin.agent.post('/hackaton').send(validHackaton(overrides)).expect(201);
  return response.body.data.id as string;
}
