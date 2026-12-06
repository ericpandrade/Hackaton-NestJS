import { describe, expect, it } from 'vitest';
import { parseCorsOrigins } from './cors-origins.js';

describe('parseCorsOrigins', () => {
  it('allows nothing when unset or empty', () => {
    expect(parseCorsOrigins(undefined)).toEqual([]);
    expect(parseCorsOrigins('')).toEqual([]);
    expect(parseCorsOrigins(' , ')).toEqual([]);
  });

  it('reads a single origin', () => {
    expect(parseCorsOrigins('http://localhost:5173')).toEqual(['http://localhost:5173']);
  });

  it('reads a comma-separated list, trimming spaces', () => {
    expect(parseCorsOrigins('http://localhost:5173, https://app.example.com')).toEqual([
      'http://localhost:5173',
      'https://app.example.com',
    ]);
  });

  it('normalises a trailing slash or path to the origin browsers send', () => {
    expect(parseCorsOrigins('https://app.example.com/')).toEqual(['https://app.example.com']);
    expect(parseCorsOrigins('https://app.example.com/login')).toEqual(['https://app.example.com']);
  });

  it('rejects a wildcard, because cookies are sent with credentials', () => {
    expect(() => parseCorsOrigins('*')).toThrow(/cannot be "\*"/);
    expect(() => parseCorsOrigins('http://localhost:5173,*')).toThrow(/cannot be "\*"/);
  });

  it('rejects an entry that is not a URL', () => {
    expect(() => parseCorsOrigins('localhost:5173/')).toThrow(/invalid origin/);
    expect(() => parseCorsOrigins('not a url')).toThrow(/invalid origin/);
  });
});
