import { ArgumentsHost, BadRequestException, Catch } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { multipartClientErrorMessage } from '@work-phelo/config';

@Catch()
export class MultipartExceptionFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const message = multipartClientErrorMessage(exception);
    super.catch(
      message !== undefined ? new BadRequestException(message) : exception,
      host,
    );
  }
}
