import { NestFactory } from '@nestjs/core';
import type { Express } from 'express';
import { ValidationPipe } from '@nestjs/common';
import { isSwaggerEnabled } from '@work-phelo/config';
import { AppModule } from './app.module';
import { setupSwagger } from './swagger.config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Preserve Express 4 nested/array query parsing on Express 5.
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.set('query parser', 'extended');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.setGlobalPrefix('api');
  if (isSwaggerEnabled()) {
    setupSwagger(app);
  }
  const port = process.env.PORT || 4005;
  await app.listen(port);
  console.log(`Subscription service running on port ${port}`);
}

void bootstrap();
