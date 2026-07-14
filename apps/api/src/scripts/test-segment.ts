#!/usr/bin/env node
/**
 * Sanity-check the ConversationAnalyzer segmentation: casual/scheduling questions must yield
 * 0 issues (no ticket), while real system problems/requests still yield issues.
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/test-segment.ts
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { PrismaModule } from '../common/services/prisma.module';
import { ConversationAnalyzerService } from '../ai-engine/conversation-analyzer.service';
import { LlmChainService } from '../ai-engine/llm-chain.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', cache: true }),
    ClsModule.forRoot({ global: true }),
    PrismaModule,
  ],
  providers: [LlmChainService, ConversationAnalyzerService],
})
class T {}

const ORG = '00000000-0000-0000-0000-000000000000';
const CASES: Array<{ name: string; text: string; expectIssue: boolean }> = [
  { name: 'casual schedule Q', text: 'Nay chủ nhật PM nghỉ rồi hã', expectIssue: false },
  { name: 'greeting', text: 'hi shop, alo', expectIssue: false },
  { name: 'progress check', text: 'check giúp e tới đâu rồi', expectIssue: false },
  { name: 'nudge fast', text: 'xử lý nhanh giúp kho, hàng hóa nhập xuất đang nhiều e', expectIssue: false },
  { name: 'nudge payment', text: 'dạ tranh thủ giúp em để làm lệnh thanh toán cho lái xe nữa nha', expectIssue: false },
  { name: 'fragment still fail', text: 'Vẫn fail nha', expectIssue: false },
  { name: 'chasing response', text: 'Xem giúp em case này luôn a hôm qua đến giờ e chưa nhận được phản hồi', expectIssue: false },
  { name: 'real lookup req', text: 'SZLU9103126 ASC0519902 kiếm giúp e chặng 2 cont chuối này với, BOY - ATP mất ở đâu kiếm ở giám sát điều phối cũng kh ra', expectIssue: true },
  { name: 'real bug', text: 'tạo đơn báo lỗi Index was out of range, không lưu được đơn', expectIssue: true },
  { name: 'real cant change', text: 'đổi điểm giao Cảng chu lai phần mềm ko cho đổi được', expectIssue: true },
  { name: 'vague ultra', text: 'đủ hết rồi mà không được, vô ultra e làm lại xem thử giúp e', expectIssue: true },
];

async function main() {
  const app = await NestFactory.createApplicationContext(T, { logger: ['error', 'warn'] });
  const analyzer = app.get(ConversationAnalyzerService);
  console.log('analyzer enabled:', analyzer.isEnabled(), '\n');

  let pass = 0;
  for (const c of CASES) {
    const res = await analyzer.analyzeConversation(
      { customerName: 'Test', messages: [{ senderType: 'contact', content: c.text, createdAt: new Date() }], status: 'open' },
      ORG,
    );
    const n = res.issues?.length ?? 0;
    const got = n > 0;
    const ok = got === c.expectIssue;
    if (ok) pass++;
    console.log(`${ok ? 'PASS' : 'FAIL'} [${c.name}] issues=${n} (expect ${c.expectIssue ? '>0' : '0'})`);
    if (n > 0) console.log(`      → ${res.issues.map((i) => i.summary).join(' | ')}`);
  }
  console.log(`\n${pass}/${CASES.length} passed`);
  await app.close();
}

main().then(() => process.exit(0)).catch((e) => { console.error('ERR', e); process.exit(1); });
