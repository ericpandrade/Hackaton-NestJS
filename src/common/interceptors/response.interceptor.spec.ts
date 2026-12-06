import { type CallHandler, type ExecutionContext, StreamableFile } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ResponseMessage } from '../decorators/response-message.decorator.js';
import { ResponseInterceptor } from './response.interceptor.js';

class PlainController {
  list() {}
}

class MessagedController {
  @ResponseMessage('Users retrieved')
  list() {}
}

function contextFor(
  controller: new () => object,
  handler: string,
  statusCode = 200,
  type = 'http',
): ExecutionContext {
  const proto = controller.prototype as Record<string, () => void>;
  return {
    getType: () => type,
    getClass: () => controller,
    getHandler: () => proto[handler],
    switchToHttp: () => ({ getResponse: () => ({ statusCode }) }),
  } as unknown as ExecutionContext;
}

const run = (context: ExecutionContext, data: unknown) => {
  const interceptor = new ResponseInterceptor(new Reflector());
  const next: CallHandler = { handle: () => of(data) };
  return lastValueFrom(interceptor.intercept(context, next));
};

describe('ResponseInterceptor', () => {
  it('wraps the result with the default "Success" message', async () => {
    await expect(run(contextFor(PlainController, 'list'), { id: 1 })).resolves.toEqual({
      statusCode: 200,
      message: 'Success',
      data: { id: 1 },
    });
  });

  it('uses the @ResponseMessage of the handler', async () => {
    const result = await run(contextFor(MessagedController, 'list'), []);
    expect(result).toEqual({ statusCode: 200, message: 'Users retrieved', data: [] });
  });

  it('reports the real response status code', async () => {
    const result = await run(contextFor(PlainController, 'list', 201), { id: 1 });
    expect(result).toMatchObject({ statusCode: 201 });
  });

  it('turns an empty result into data: null', async () => {
    const result = await run(contextFor(PlainController, 'list', 204), undefined);
    expect(result).toEqual({ statusCode: 204, message: 'Success', data: null });
  });

  it('leaves streamed files untouched', async () => {
    const file = new StreamableFile(Buffer.from('x'));
    await expect(run(contextFor(PlainController, 'list'), file)).resolves.toBe(file);
  });

  it('ignores non-HTTP contexts', async () => {
    await expect(run(contextFor(PlainController, 'list', 200, 'rpc'), 'raw')).resolves.toBe('raw');
  });
});
