import { describe, expect, it } from 'vitest';
import { DEFAULT_CACHE_TTL_MS, parseCacheTtl } from './cache-ttl.js';

describe('parseCacheTtl', () => {
  it('defaults to 1 minute when unset or blank', () => {
    expect(DEFAULT_CACHE_TTL_MS).toBe(60_000);
    expect(parseCacheTtl(undefined)).toBe(60_000);
    expect(parseCacheTtl('')).toBe(60_000);
    expect(parseCacheTtl('   ')).toBe(60_000);
  });

  it('turns the env string into a number of milliseconds', () => {
    expect(parseCacheTtl('300000')).toBe(300_000);
    expect(typeof parseCacheTtl('60000')).toBe('number');
  });

  it.each(['0', '-5', '1.5', 'abc', '1m', '60s'])('rejects "%s"', (value) => {
    expect(() => parseCacheTtl(value)).toThrow(/CACHE_TTL_MS/);
  });
});
