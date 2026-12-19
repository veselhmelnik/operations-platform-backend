import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ProblemDetails } from '../problem-details-interface';
import { ExtractedError } from '../extracted-error-interface';

function getErrorTitle(status: number): string {
  const titles: Record<number, string> = {
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    409: 'Conflict',
    429: 'Too Many Requests',
    500: 'Internal Server Error',
  };

  return titles[status] ?? 'HTTP Error';
}

function extractMessage(response: unknown): string {
  if (typeof response === 'string') {
    return response;
  }

  if (
    typeof response === 'object' &&
    response !== null &&
    'message' in response
  ) {
    const message = response.message;

    if (typeof message === 'string') {
      return message;
    }

    if (
      Array.isArray(message) &&
      message.every((item): item is string => typeof item === 'string')
    ) {
      return 'One or more validation errors occurred.';
    }
  }

  return 'An unexpected error occurred';
}

function isStringArrayRecord(
  value: unknown,
): value is Record<string, string[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;

  return Object.values(value).every(
    (item) => Array.isArray(item) && item.every((el) => typeof el === 'string'),
  );
}
function extractError(response: unknown): ExtractedError {
  const error: ExtractedError = {
    message: 'An unexpected error occurred.',
  };
  if (typeof response === 'string') {
    error.message = response;
  }
  if (typeof response === 'object' && response !== null) {
    if ('message' in response) {
      error.message =
        typeof response.message === 'string'
          ? response.message
          : 'An unexpected error occurred.';
    }
    if ('code' in response && typeof response.code === 'string') {
      error.code = response.code;
    }
    if ('errors' in response && isStringArrayRecord(response.errors)) {
      error.errors = response.errors;
    }
  }
  return error;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const ctx = host.switchToHttp();

    const request = ctx.getRequest();
    const response = ctx.getResponse();

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    const isServerError = status >= 500;

    const detail = isServerError
      ? 'An unexpected error occurred.'
      : extractMessage(exceptionResponse);
    const problem: ProblemDetails = {
      status,
      title: getErrorTitle(status),
      detail,
      instance: httpAdapter.getRequestUrl(request),
      extensions: isServerError
        ? { message: 'An unexpected error occurred.' }
        : extractError(exceptionResponse),
    };

    httpAdapter.reply(response, problem, status);
  }
}
