import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import type { ApiResponse } from '../interceptors/response.interceptor.js';

const VALIDATION_FAILED = 'Validation failed';
const INTERNAL_ERROR = 'Internal server error';

/**
 * Turns every exception into the same envelope the ResponseInterceptor gives successes:
 * { statusCode, message, data }. `data` is null, except for validation errors, where it
 * lists every problem found.
 *
 * Only routes handled by Nest pass through here. The /api/auth/* routes belong to
 * Better Auth, which keeps its own error format.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    // The body may already be on its way (a stream that failed halfway): nothing left to send.
    if (response.headersSent) return;

    const body = this.toBody(exception);
    if (body.statusCode >= 500) {
      this.logger.error(
        exception instanceof Error ? exception.message : String(exception),
        exception instanceof Error ? exception.stack : undefined,
      );
    }
    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ApiResponse<string[]> {
    // Anything that is not an HttpException is a bug or an outage. Its message can hold
    // SQL, paths or secrets, so the client only ever sees a generic one (it is logged).
    if (!(exception instanceof HttpException)) {
      return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: INTERNAL_ERROR, data: null };
    }

    const statusCode = exception.getStatus();
    const payload = exception.getResponse();
    const raw =
      typeof payload === 'string' ? payload : (payload as { message?: unknown }).message;

    // The Zod pipe reports one message per invalid field, as an array.
    if (Array.isArray(raw)) {
      return { statusCode, message: VALIDATION_FAILED, data: raw.map(String) };
    }
    return {
      statusCode,
      message: typeof raw === 'string' ? raw : exception.message,
      data: null,
    };
  }
}
