import type { ApiError } from '@clicklore/protocol/api';
import type { FastifyError, FastifyInstance } from 'fastify';

/** Error with an HTTP status and a stable machine-readable code, rendered as `ApiError`. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, code = 'bad_request') =>
  new HttpError(400, code, message);
export const unauthorized = (message = 'Not signed in') =>
  new HttpError(401, 'unauthorized', message);
export const forbidden = (message = 'Not allowed') => new HttpError(403, 'forbidden', message);
export const notFound = (message = 'Not found') => new HttpError(404, 'not_found', message);
export const conflict = (message: string, code = 'conflict') => new HttpError(409, code, message);
export const tooManyRequests = (message = 'Too many requests') =>
  new HttpError(429, 'rate_limited', message);

export function errorBody(code: string, message: string): ApiError {
  return { error: { code, message } };
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    if (error instanceof HttpError) {
      return reply.status(error.status).send(errorBody(error.code, error.message));
    }
    const status = error.statusCode ?? 500;
    if (status >= 500) {
      request.log.error({ err: error }, 'request failed');
      return reply.status(500).send(errorBody('internal', 'Internal server error'));
    }
    // Fastify's own 4xx errors (body too large, bad JSON, unsupported media type, ...)
    return reply.status(status).send(errorBody(fastifyCode(error.code), error.message));
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send(errorBody('not_found', 'Route not found'));
  });
}

function fastifyCode(code: string | undefined): string {
  if (!code) return 'bad_request';
  return code.replace(/^FST_ERR_/, '').toLowerCase();
}
