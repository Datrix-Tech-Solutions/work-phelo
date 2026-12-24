import { ArgumentsHost, BadRequestException, Catch } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import {
  multipartBadRequestMessage,
  multipartClientErrorMessage,
} from '@work-phelo/config';

@Catch()
export class MultipartExceptionFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const message =
      exception instanceof BadRequestException
        ? multipartBadRequestMessage(exception.message)
        : multipartClientErrorMessage(exception);
    super.catch(
      message !== undefined ? new BadRequestException(message) : exception,
      host,
    );
  }
}
