import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { Express } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { SafeHttpExceptionFilter } from './common/http-exception.filter';
import { HttpLogSink, requestLogging } from './common/request-logging';
import { integrityJsonBoundary } from './request-integrity/raw-request';

export function configureApplication(
  app: INestApplication,
  log?: HttpLogSink,
  integrityEnabled = false,
): void {
  // Preserve Express 4 nested/array query parsing on Express 5.
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.set('query parser', 'extended');
  app.enableShutdownHooks();
  app.use(requestLogging(log));
  app.use(helmet());
  app.use(cookieParser());
  app.use(integrityJsonBoundary(integrityEnabled));
  app.useGlobalFilters(new SafeHttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      validationError: { target: false, value: false },
    }),
  );
  app.setGlobalPrefix('api');
}
