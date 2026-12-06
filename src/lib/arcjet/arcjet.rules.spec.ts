import { describe, expect, it } from 'vitest';
import { buildArcjetRules, parseArcjetMode } from './arcjet.rules.js';

describe('parseArcjetMode', () => {
  it('defaults to DRY_RUN, so blocking is always an explicit choice', () => {
    expect(parseArcjetMode(undefined)).toBe('DRY_RUN');
  });

  it.each(['LIVE', 'DRY_RUN'] as const)('accepts %s', (mode) => {
    expect(parseArcjetMode(mode)).toBe(mode);
  });

  it.each(['live', 'dry_run', 'BLOCK', '', ' LIVE'])('rejects "%s" instead of guessing', (mode) => {
    expect(() => parseArcjetMode(mode)).toThrow(/ARCJET_MODE must be LIVE or DRY_RUN/);
  });
});

describe('buildArcjetRules', () => {
  // Each Arcjet rule factory returns an array of rules; flatten to look at them.
  const rulesIn = (mode: 'LIVE' | 'DRY_RUN') =>
    buildArcjetRules(mode).flat() as unknown as Record<string, unknown>[];

  it('applies Shield and a per-IP sliding-window rate limit', () => {
    const [shield, rateLimit] = rulesIn('LIVE');
    expect(shield).toMatchObject({ type: 'SHIELD' });
    expect(rateLimit).toMatchObject({ type: 'RATE_LIMIT', algorithm: 'SLIDING_WINDOW' });
  });

  it('allows 10 requests per minute', () => {
    const rateLimit = rulesIn('LIVE')[1];
    expect(rateLimit).toMatchObject({ max: 10, interval: 60 });
  });

  it.each(['LIVE', 'DRY_RUN'] as const)('gives every rule the mode %s', (mode) => {
    for (const rule of rulesIn(mode)) expect(rule.mode).toBe(mode);
  });
});
