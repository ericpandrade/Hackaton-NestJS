export const DEFAULT_CACHE_TTL_MS = 60_000;

/**
 * Parses CACHE_TTL_MS. Env values are strings, and cache-manager adds the TTL to Date.now(),
 * so a raw "60000" would be concatenated instead of summed: it must become a number first.
 */
export function parseCacheTtl(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_CACHE_TTL_MS;

  const ttl = Number(raw);
  // 0 would mean "never expire" in cache-manager, which this app does not want by accident.
  if (!Number.isInteger(ttl) || ttl <= 0) {
    throw new Error(`CACHE_TTL_MS must be a positive integer in milliseconds, got "${raw}".`);
  }
  return ttl;
}
