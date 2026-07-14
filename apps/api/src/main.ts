import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { join } from 'path';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true, // Required for webhook signature validation
  });

  // Enable graceful shutdown hooks
  app.enableShutdownHooks();

  // Security headers (HSTS, X-Frame-Options, X-Content-Type-Options, etc.).
  // CSP is disabled here because this server also serves the SPA + Swagger UI,
  // whose inline assets would otherwise be blocked; enable a tailored CSP at the
  // reverse-proxy/CDN layer if stricter policy is required.
  app.use(helmet({ contentSecurityPolicy: false }));

  // Global validation pipe with strict settings
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // CORS configuration
  const corsOrigin = process.env.CORS_ORIGIN?.split(',').map((o) => o.trim());

  if (!corsOrigin || corsOrigin.length === 0) {
    throw new Error(
      'CORS_ORIGIN environment variable is required. ' +
        'Set it in .env file (e.g., CORS_ORIGIN=http://localhost:3000,http://localhost:4200)',
    );
  }

  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Organization-Id', 'X-Department-Id'],
  });

  // API prefix
  app.setGlobalPrefix('api/v1');

  // Swagger API documentation
  const config = new DocumentBuilder()
    .setTitle('Multi-tenant AI Chatbot API')
    .setDescription(
      'Vietnamese-optimized AI chatbot with RAG, SLA tracking, and multi-tenant support',
    )
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'JWT',
        description: 'Enter JWT token',
        in: 'header',
      },
      'JWT-auth',
    )
    .addTag('auth', 'Authentication endpoints')
    .addTag('organizations', 'Organization management')
    .addTag('knowledge-base', 'Knowledge base & RAG')
    .addTag('conversations', 'Chat conversations')
    .addTag('ai-engine', 'AI processing')
    .addTag('integrations', 'Third-party integrations')
    .addTag('sla', 'SLA tracking & metrics')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'Chatbot SaaS API Documentation',
    customCss: '.swagger-ui .topbar { display: none }',
  });

  // Serve frontend SPA static files (after all API routes)
  // __dirname at runtime = dist/apps/api/ → need to go up to project root
  const webDist = join(__dirname, '..', '..', '..', 'apps', 'web', 'dist');
  // Zalo OA OAuth: Zalo ignores unregistered redirect_uri overrides and sends the
  // grant code to the app's REGISTERED callback (this domain's root). The static
  // middleware would serve index.html and the SPA would drop the query string,
  // silently losing the single-use code — so intercept BEFORE static assets and
  // forward to the exchange endpoint.
  app.use((req: any, res: any, next: any) => {
    if (req.query?.code && !req.path.startsWith('/api/') && (req.path === '/' || req.query?.oa_id)) {
      const qs = new URLSearchParams(req.query as Record<string, string>).toString();
      return res.redirect(302, `/api/v1/zalo/oauth-callback?${qs}`);
    }
    next();
  });
  app.useStaticAssets(webDist);
  // SPA fallback: serve index.html for non-API routes
  app.use((req: any, res: any, next: any) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(join(webDist, 'index.html'));
  });

  const port = process.env.PORT || 3000;
  await app.listen(port, '0.0.0.0');

  const { Logger } = await import('@nestjs/common');
  const logger = new Logger('Bootstrap');
  logger.log(`Application running on http://localhost:${port}`);
  logger.log(`API Docs: http://localhost:${port}/api/docs`);
  logger.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
}

bootstrap();
