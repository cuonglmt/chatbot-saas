#!/usr/bin/env node
/**
 * End-to-end test of the orchestrator's REAL buildSourceContext (ticket-enrichment path) WITHOUT
 * booting queues/cron (which would attach a 2nd consumer to the live Redis queue). We build a
 * minimal Nest context (Config+Cls+Prisma), construct ImageAgentService, then instantiate the
 * real OrchestratorService with the three deps buildSourceContext uses (prisma/config/imageAgent)
 * and nulls for the rest (constructor only reads config). Calling the actual private method runs
 * the exact prod code: fetch → re-host (writes file_data) → vision describe → format block.
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/test-vision-flow.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { PrismaService } from '../common/services/prisma.service';
import { ImageAgentService } from '../orchestrator/services/image-agent.service';
import { ContextAgentService } from '../orchestrator/services/context-agent.service';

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
  const config = app.get(ConfigService);
  const imageAgent = app.get(ImageAgentService);

  // Context assembly now lives in ContextAgentService; groupContext null (build without convId).
  const ctxAgent = new ContextAgentService(config, prisma, imageAgent, null as any);

  // Attachments are stored with fileType 'file' (not 'image'); the orchestrator doesn't filter
  // by type — fetchImage's content-type check decides. So pick the most recent attachment whose
  // name looks like an image, to land on a conversation that actually has a screenshot.
  // ATT_ID=<uuid> targets a specific attachment's conversation (to demo a known error image).
  const att = process.env.ATT_ID
    ? await prisma.attachment.findUnique({
        where: { id: process.env.ATT_ID },
        select: { message: { select: { conversationId: true } } },
      })
    : await prisma.attachment.findFirst({
        where: { fileName: { contains: '.jpg' } },
        orderBy: { createdAt: 'desc' },
        select: { message: { select: { conversationId: true } } },
      });
  const convId = att?.message?.conversationId;
  if (!convId) { console.log('No image-like attachment found.'); await app.close(); return; }

  const batch = await prisma.chatwootMessage.findMany({
    where: { conversationId: convId, senderType: 'contact' },
    orderBy: { createdAt: 'asc' },
    take: 20,
    select: {
      id: true, content: true, senderType: true,
      attachments: { select: { id: true, fileUrl: true, fileType: true, fileName: true } },
    },
  });
  const imgCount = batch.reduce((n, m) => n + m.attachments.length, 0);
  console.log(`conversation ${convId} — ${batch.length} contact msgs, ${imgCount} attachments\n`);

  const block = await ctxAgent.build(batch);
  console.log('=== sourceContext (embedded into ticket description) ===');
  console.log(block || '(undefined — no content)');

  // Hit the LIVE prod server (pm2 on :3000) to confirm the re-hosted link serves bytes.
  const rehosted = await prisma.attachment.findFirst({
    where: { message: { conversationId: convId }, fileData: { not: null } },
    select: { id: true },
  });
  if (rehosted) {
    const url = `http://localhost:3000/api/v1/attachments/${rehosted.id}/raw`;
    try {
      const r = await fetch(url);
      const buf = Buffer.from(await r.arrayBuffer());
      console.log(`\nre-host check: ${url}\n  -> HTTP ${r.status}, ${r.headers.get('content-type')}, ${buf.length}B`);
    } catch (e: any) {
      console.log(`\nre-host check failed: ${e?.message}`);
    }
  } else {
    console.log('\nre-host check: no attachment got file_data (vision/fetch path did not run)');
  }

  await app.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERR', e); process.exit(1); });
