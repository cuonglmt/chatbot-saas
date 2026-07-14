#!/usr/bin/env node
/**
 * Deterministic check of the "Bối cảnh nhóm" block: seed a group buffer with a realistic mix
 * (reporter's own messages + an ASM/OA reply + ANOTHER member's freight chatter), then call the
 * real OrchestratorService.buildGroupContextBlock and print the result. Proves the filter keeps
 * reporter + ASM and drops other members, and dedups the @ message already shown verbatim.
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/test-group-context.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { ZaloGroupContextService } from '../integrations/zalo/zalo-group-context.service';
import { ContextAgentService } from '../orchestrator/services/context-agent.service';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }), ClsModule.forRoot({ global: true })],
  providers: [ZaloGroupContextService],
})
class T {}

const CONV = 999999; // throwaway test conversation id
const GROUP = 'test-group-demo';
const REPORTER = 'reporter-A';

async function main() {
  const app = await NestFactory.createApplicationContext(T, { logger: ['error', 'warn'] });
  const config = app.get(ConfigService);
  const gctx = app.get(ZaloGroupContextService);

  const now = Date.now();
  // Reporter A's lead-up + an OTHER member's freight chatter + reporter A's @ + an ASM reply.
  await gctx.record(GROUP, { t: now - 4000, oa: false, s: REPORTER, name: 'Chị Lan', text: 'kho 070 nhận chuyến DI1976112 rồi mà app tài xế chưa cập nhật' });
  await gctx.record(GROUP, { t: now - 3000, oa: false, s: 'other-B', name: 'Khách', text: 'còn 1x40 đóng Hải Phòng mai, ace nào có xe ới em 0789xxx' });
  await gctx.record(GROUP, { t: now - 2000, oa: false, s: REPORTER, name: 'Chị Lan', text: '[@2000189048102850981] kiểm tra giúp e chuyến DI1976112 app tài xế còn treo' });
  await gctx.record(GROUP, { t: now - 1000, oa: true, s: 'oa', name: 'ASM/OA', text: 'dạ team đang check, do kho bấm nhận chưa đồng bộ, e đợi ít phút' });
  await gctx.mapConversation(CONV, GROUP, REPORTER);

  // buildGroupContextBlock only uses groupContext; prisma/imageAgent unused here.
  const ctxAgent = new ContextAgentService(config, null as any, null as any, gctx);
  // batch = the @ message (same as the verbatim shown in the ticket → should be deduped out).
  const batch = [{ senderType: 'contact', content: '[@2000189048102850981] kiểm tra giúp e chuyến DI1976112 app tài xế còn treo' }];

  const block = await (ctxAgent as any).buildGroupContextBlock(batch, CONV);
  console.log('=== buildGroupContextBlock output ===');
  console.log(block || '(undefined)');
  console.log('\nExpected: keep "Chị Lan" lead-up + ASM/OA reply; DROP other-B freight chatter; DROP the deduped @ line.');
  await app.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERR', e); process.exit(1); });
