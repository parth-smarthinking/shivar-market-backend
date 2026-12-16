import 'dotenv/config';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { Response } from 'express';
import { AppModule } from './app.module.js';
import { reqId } from './common/core.js';

@Catch()
class ErrorFilter implements ExceptionFilter {
  private log = new Logger('API');
  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = reqId();
    if (err instanceof HttpException) {
      const body = err.getResponse();
      const payload = typeof body === 'object' && body && 'error' in body
        ? { ...(body as { error: object }), error: { ...(body as { error: object }).error, requestId } }
        : { error: { code: err.getStatus() === 404 ? 'NOT_FOUND' : 'HTTP_' + err.getStatus(), requestId } };
      return res.status(err.getStatus()).json(payload);
    }
    this.log.error(err);
    res.status(500).json({ error: { code: 'INTERNAL', requestId } });
  }
}

async function bootstrap() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO !== '1') {
    throw new Error('Shivar demo build refuses to run in production: seed data and test identities are enabled.');
  }
  const app = await NestFactory.create(AppModule);
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ErrorFilter());
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000', credentials: true });
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Shivar API')
      .setDescription('Village market dashboard and portal (BRD A-09b). Demo build: fixed clock, fictional data.')
      .setVersion('1.0')
      .addCookieAuth('shivar_session')
      .build(),
  );
  SwaggerModule.setup('api/docs', app, doc, { jsonDocumentUrl: 'api/v1/openapi.json' });
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '127.0.0.1');
  // Keep idle connections open longer than the web proxy does. Node's 5 s default lets the proxy reuse a
  // connection the API has just closed, which shows up as an occasional failed request.
  const server = app.getHttpServer();
  server.keepAliveTimeout = 75_000;
  server.headersTimeout = 80_000;
  new Logger('Shivar').log(`API on http://127.0.0.1:${port}/api/v1 · docs at /api/docs`);
}
await bootstrap();
