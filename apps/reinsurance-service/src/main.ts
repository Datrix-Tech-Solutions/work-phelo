import { ValidationPipe } from '@nestjs/common';
import type { Express } from 'express';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import { isSwaggerEnabled } from '@work-phelo/config';
import { AppModule } from './app.module';
import { MultipartExceptionFilter } from './common/multipart-exception.filter';
import { assertReinsuranceRuntimeEnv } from './config/runtime-env';
import { setupSwagger } from './swagger.config';

const ORDINARY_BODY_LIMIT = process.env.HTTP_BODY_LIMIT ?? '1mb';

async function bootstrap() {
  assertReinsuranceRuntimeEnv();

  const app = await NestFactory.create(AppModule, { bodyParser: false });
  // Preserve Express 4 nested/array query parsing on Express 5.
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.set('query parser', 'extended');
  app.enableShutdownHooks();
  app.useGlobalFilters(
    new MultipartExceptionFilter(app.get(HttpAdapterHost).httpAdapter),
  );
  app.use(json({ limit: ORDINARY_BODY_LIMIT }));
  app.use(urlencoded({ extended: true, limit: ORDINARY_BODY_LIMIT }));
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.setGlobalPrefix('api');

  if (isSwaggerEnabled()) {
    setupSwagger(app);
  }

  const port = process.env.PORT || 4007;
  await app.listen(port);
  console.log(`Reinsurance service running on port ${port}`);
}

void bootstrap();
