import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { Express } from 'express';
import { json, urlencoded } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { requestLogging } from './common/request-logging';

export function configureApplication(app: INestApplication): void {
  // Preserve Express 4 nested/array query parsing on Express 5.
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.set('query parser', 'extended');
  app.enableShutdownHooks();
  const limit = process.env.HTTP_BODY_LIMIT ?? '1mb';
  app.use(json({ limit }));
  app.use(urlencoded({ extended: true, limit }));
  app.use(helmet());
  app.use(cookieParser());
  app.use(requestLogging());
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.setGlobalPrefix('api');
}
