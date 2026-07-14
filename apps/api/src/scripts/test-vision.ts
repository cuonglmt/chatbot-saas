#!/usr/bin/env node
/**
 * Verify the ImageAgent end-to-end on real customer attachments: download from Chatwoot +
 * run Gemini vision to extract error info.
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/test-vision.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { ImageAgentService } from '../orchestrator/services/image-agent.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
  ],
  providers: [ImageAgentService],
})
class T {}

async function main() {
  const app = await NestFactory.createApplicationContext(T, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);
  const agent = app.get(ImageAgentService);
  console.log('vision enabled:', agent.isEnabled());

  const atts = await prisma.attachment.findMany({
    orderBy: { createdAt: 'desc' },
    take: 6,
    select: { id: true, fileUrl: true, fileName: true },
  });
  console.log(`testing ${atts.length} recent attachments\n`);

  for (const a of atts) {
    const img = await agent.fetchImage(a.fileUrl);
    console.log(`── ${a.id} (${a.fileName})`);
    console.log(`   fetch: ${img ? `${img.bytes.length}B ${img.mime}` : 'null (not an image / fetch failed)'}`);
    if (img) {
      const d = await agent.describe(img.bytes, img.mime);
      console.log(`   vision: ${d ? d.replace(/\n/g, ' ').slice(0, 400) : 'null (vision failed/disabled)'}`);
    }
  }
  await app.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERR', e); process.exit(1); });
