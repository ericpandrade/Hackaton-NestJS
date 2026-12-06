import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setupApp } from './app.setup.js';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';

describe('setupApp', () => {
  const useGlobalInterceptors = vi.fn();
  const enableCors = vi.fn();

  // A stand-in for the Nest app: it hands out a Reflector and a ConfigService that reads `env`.
  const appWith = (env: Record<string, string | undefined>) =>
    ({
      useGlobalInterceptors,
      enableCors,
      get: (token: unknown) =>
        token === ConfigService ? { get: (key: string) => env[key] } : new Reflector(),
    }) as unknown as INestApplication;

  beforeEach(() => {
    useGlobalInterceptors.mockReset();
    enableCors.mockReset();
  });

  it('registers the ResponseInterceptor globally', () => {
    setupApp(appWith({}));
    expect(useGlobalInterceptors).toHaveBeenCalledOnce();
    expect(useGlobalInterceptors.mock.calls[0]![0]).toBeInstanceOf(ResponseInterceptor);
  });

  it('keeps CORS off when CORS_ALLOWED_ORIGIN is unset or empty', () => {
    setupApp(appWith({}));
    setupApp(appWith({ CORS_ALLOWED_ORIGIN: '' }));
    expect(enableCors).not.toHaveBeenCalled();
  });

  it('enables CORS for exactly the configured origins, with credentials and PATCH', () => {
    setupApp(appWith({ CORS_ALLOWED_ORIGIN: 'http://localhost:5173, https://app.example.com/' }));

    expect(enableCors).toHaveBeenCalledOnce();
    const options = enableCors.mock.calls[0]![0] as {
      origin: string[];
      credentials: boolean;
      methods: string[];
    };
    expect(options.origin).toEqual(['http://localhost:5173', 'https://app.example.com']);
    expect(options.credentials).toBe(true);
    expect(options.methods).toEqual(
      expect.arrayContaining(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']),
    );
  });

  it('fails at startup on an invalid origin list instead of running with CORS half-set', () => {
    expect(() => setupApp(appWith({ CORS_ALLOWED_ORIGIN: '*' }))).toThrow(/CORS_ALLOWED_ORIGIN/);
  });
});
