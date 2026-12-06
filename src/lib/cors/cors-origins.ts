/**
 * Parses CORS_ALLOWED_ORIGIN: a comma-separated list of exact origins, e.g.
 * "http://localhost:5173,https://app.example.com". Empty or unset means no origin is allowed.
 *
 * Shared by main.ts (CORS) and auth.ts (Better Auth trustedOrigins), so both always agree.
 */
export function parseCorsOrigins(raw: string | undefined): string[] {
  const entries = (raw ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  return entries.map((entry) => {
    // Cookies travel with these requests (credentials), and browsers reject "*" in that case.
    if (entry === '*') {
      throw new Error('CORS_ALLOWED_ORIGIN cannot be "*": list the exact origins instead.');
    }
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      throw new Error(`CORS_ALLOWED_ORIGIN has an invalid origin: "${entry}".`);
    }
    // "localhost:5173" parses as a URL with the scheme "localhost:" (origin "null"), so the
    // scheme has to be checked: a missing "http://" must fail loudly, not allow "null".
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`CORS_ALLOWED_ORIGIN has an invalid origin: "${entry}" (use http:// or https://).`);
    }
    // Normalises "http://localhost:5173/" to "http://localhost:5173", the form browsers send.
    return url.origin;
  });
}
