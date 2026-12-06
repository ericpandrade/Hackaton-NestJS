import { shield, slidingWindow } from '@arcjet/nest';

export type ArcjetRuleMode = 'LIVE' | 'DRY_RUN';

const RULE_MODES: readonly ArcjetRuleMode[] = ['LIVE', 'DRY_RUN'];

/**
 * Parses ARCJET_MODE. Unset means DRY_RUN (log only, never blocks): going LIVE has to be an
 * explicit choice. Any other value fails at startup instead of silently picking a mode.
 */
export function parseArcjetMode(raw: string | undefined): ArcjetRuleMode {
  const mode = raw ?? 'DRY_RUN';
  if (!RULE_MODES.includes(mode as ArcjetRuleMode)) {
    throw new Error(`ARCJET_MODE must be LIVE or DRY_RUN, got "${mode}"`);
  }
  return mode as ArcjetRuleMode;
}

/** Global Arcjet rules applied to every route: Shield (WAF) and per-IP rate limiting. */
export function buildArcjetRules(mode: ArcjetRuleMode) {
  return [
    shield({ mode }),
    slidingWindow({
      mode,
      interval: '1m',
      max: 10,
    }),
  ];
}
