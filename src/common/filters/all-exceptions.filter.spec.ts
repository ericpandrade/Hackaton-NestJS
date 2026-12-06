import {
  type ArgumentsHost,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function fakeResponse(headersSent = false) {
  const response = { headersSent, status: vi.fn(), json: vi.fn() };
  response.status.mockReturnValue(response);
  return response;
}

const hostFor = (response: ReturnType<typeof fakeResponse>) =>
  ({ switchToHttp: () => ({ getResponse: () => response }) }) as unknown as ArgumentsHost;

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  let logError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    logError.mockRestore();
  });

  function run(exception: unknown) {
    const response = fakeResponse();
    filter.catch(exception, hostFor(response));
    return response;
  }

  it('wraps an HttpException in the { statusCode, message, data } envelope', () => {
    const response = run(new NotFoundException('Hackaton 1 not found'));
    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 404,
      message: 'Hackaton 1 not found',
      data: null,
    });
  });

  it.each([
    [new UnauthorizedException(), 401, 'Unauthorized'],
    [new ForbiddenException('Insufficient permissions'), 403, 'Insufficient permissions'],
    [new ConflictException('You already joined this hackaton'), 409, 'You already joined this hackaton'],
  ])('keeps the status and message of %s', (exception, statusCode, message) => {
    const response = run(exception);
    expect(response.status).toHaveBeenCalledWith(statusCode);
    expect(response.json).toHaveBeenCalledWith({ statusCode, message, data: null });
  });

  it('reports validation errors as "Validation failed" with the list in data', () => {
    const response = run(
      new BadRequestException(['name: Required', 'endDate: endDate must be after startDate']),
    );
    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 400,
      message: 'Validation failed',
      data: ['name: Required', 'endDate: endDate must be after startDate'],
    });
  });

  it('accepts an HttpException built from a plain string', () => {
    const response = run(new HttpException('Teapot', 418));
    expect(response.json).toHaveBeenCalledWith({ statusCode: 418, message: 'Teapot', data: null });
  });

  it('hides the details of an unexpected error and logs them', () => {
    const response = run(new Error('relation "hackaton" does not exist'));
    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
      data: null,
    });
    expect(JSON.stringify(response.json.mock.calls)).not.toContain('relation');
    expect(logError).toHaveBeenCalledWith(
      'relation "hackaton" does not exist',
      expect.any(String),
    );
  });

  it('handles a thrown value that is not an Error', () => {
    const response = run('boom');
    expect(response.status).toHaveBeenCalledWith(500);
    expect(logError).toHaveBeenCalledWith('boom', undefined);
  });

  it('does not log client errors', () => {
    run(new NotFoundException());
    expect(logError).not.toHaveBeenCalled();
  });

  it('does nothing when the response has already started', () => {
    const response = fakeResponse(true);
    filter.catch(new Error('late failure'), hostFor(response));
    expect(response.status).not.toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
  });
});
