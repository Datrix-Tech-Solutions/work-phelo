import {
  ArgumentsHost,
  BadRequestException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { Prisma } from '../../prisma/generated/client';
import { GlobalExceptionFilter } from './prisma-exception.filter';

function createHost() {
  const status = jest.fn().mockReturnThis();
  const json = jest.fn().mockReturnThis();
  const getResponse = jest.fn(() => ({ status, json }));
  const getRequest = jest.fn(() => ({
    method: 'POST',
    url: '/tenants/tenant-1/document-profile/logo',
  }));
  const switchToHttp = jest.fn(() => ({ getResponse, getRequest }));

  return {
    host: { getType: () => 'http', switchToHttp } as unknown as ArgumentsHost,
    status,
    json,
  };
}

describe('GlobalExceptionFilter', () => {
  it.each([
    ['LIMIT_UNEXPECTED_FILE', 'Unexpected field'],
    ['LIMIT_FIELD_NESTING', 'Multipart field nesting limit exceeded'],
    ['LIMIT_FIELD_ARRAY_INDEX', 'Multipart field array index limit exceeded'],
    ['INVALID_FIELD_NAME', 'Invalid multipart field name'],
  ])('maps Multer client code %s to 400', (code, message) => {
    const filter = new GlobalExceptionFilter();
    const { host, status, json } = createHost();
    const error = Object.assign(new Error('Raw parser message'), {
      name: 'MulterError',
      code,
    });

    filter.catch(error, host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      message,
      error: 'Bad Request',
    });
  });

  it.each([
    ['Unexpected file field', 'Unexpected field'],
    ['Field name nesting too deep', 'Multipart field nesting limit exceeded'],
    [
      'Field name array index too large',
      'Multipart field array index limit exceeded',
    ],
    ['Invalid field name', 'Invalid multipart field name'],
  ])('normalizes the Nest 11 multipart message %s', (rawMessage, message) => {
    for (const suffix of ['', ' - client-field - suffix']) {
      const { host, status, json } = createHost();
      new GlobalExceptionFilter().catch(
        new BadRequestException(rawMessage + suffix),
        host,
      );
      expect(status).toHaveBeenCalledWith(400);
      expect(json).toHaveBeenCalledWith({
        statusCode: 400,
        message,
        error: 'Bad Request',
      });
    }
  });

  it.each([
    new BadRequestException(['Required value missing']),
    new BadRequestException('Unexpected file field configuration invalid'),
    new PayloadTooLargeException('File too large'),
  ])('preserves unrelated HTTP exceptions: %s', (exception) => {
    const { host, status, json } = createHost();
    new GlobalExceptionFilter().catch(exception, host);
    expect(status).toHaveBeenCalledWith(exception.getStatus());
    expect(json).toHaveBeenCalledWith(exception.getResponse());
  });

  it('does not classify a plain Error with a parser-like message as a client error', () => {
    const { host, status, json } = createHost();
    new GlobalExceptionFilter().catch(
      new Error('Unexpected file field - internal detail'),
      host,
    );
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'An unexpected error occurred',
      error: 'Internal Server Error',
    });
  });

  it.each([
    ['MulterError', 'STREAM_DESTROYED'],
    ['Error', 'LIMIT_UNEXPECTED_FILE'],
  ])('keeps unrecognized %s/%s errors as server failures', (name, code) => {
    const filter = new GlobalExceptionFilter();
    const { host, status, json } = createHost();
    const error = Object.assign(new Error('Internal detail'), { name, code });

    filter.catch(error, host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'An unexpected error occurred',
      error: 'Internal Server Error',
    });
  });

  it('returns an actionable message for missing database schema errors', () => {
    const filter = new GlobalExceptionFilter();
    const { host, status, json } = createHost();
    const error = new Prisma.PrismaClientKnownRequestError(
      'The table `TenantDocumentProfile` does not exist.',
      {
        code: 'P2021',
        clientVersion: '5.22.0',
        meta: { table: 'TenantDocumentProfile' },
      },
    );

    filter.catch(error, host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message:
        'Database schema is not up to date. Run the latest Auth migrations and retry.',
      error: 'INTERNAL_SERVER_ERROR',
    });
  });
});
