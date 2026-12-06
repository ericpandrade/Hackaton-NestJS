import { shield, slidingWindow } from '@arcjet/nest';

export type ArcjetRuleMode = 'LIVE' | 'DRY_RUN';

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
