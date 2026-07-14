import OpenAI from 'openai';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const llmKey = process.env.LLM_API_KEY || '';

async function testAnalyzer() {
  console.log('=== Test Conversation Analyzer (Groq) ===\n');

  if (!llmKey) {
    console.error('LLM_API_KEY not set');
    return;
  }

  console.log(`Groq Key: ${llmKey.substring(0, 10)}...\n`);

  const groq = new OpenAI({ apiKey: llmKey });

  const testCases = [
    {
      name: 'Bug report - should CREATE ticket',
      input: {
        customerName: 'Nguyen Van A',
        status: 'open',
        messages: [
          '[contact] Xin chao, toi gap loi khi dang nhap he thong Helix',
          '[agent] Chao anh, anh co the mo ta loi cu the khong a?',
          '[contact] Man hinh bao "403 Forbidden" khi toi dang nhap. Loi tu sang nay, team 5 nguoi khong ai vao duoc.',
        ],
      },
    },
    {
      name: 'Thanks/resolved - should NOT create',
      input: {
        customerName: 'Tran Thi B',
        status: 'resolved',
        messages: [
          '[contact] Cam on anh da ho tro, moi thu ok roi.',
          '[agent] Da, khong co gi chi. Chuc chi ngay tot lanh!',
        ],
      },
    },
    {
      name: 'Feature request - should CREATE ticket',
      input: {
        customerName: 'Le Van C',
        status: 'open',
        messages: [
          '[contact] Toi muon yeu cau them chuc nang export bao cao ra file Excel hang thang',
          '[agent] Da tiep nhan yeu cau. Anh can export nhung truong nao?',
          '[contact] Can export: ten khach hang, so luong don hang, doanh thu. Format .xlsx nhe.',
        ],
      },
    },
    {
      name: 'Just greeting - should NOT create',
      input: {
        customerName: 'Pham D',
        status: 'open',
        messages: ['[contact] Xin chao'],
      },
    },
  ];

  const prompt = (
    tc: any,
  ) => `You are a customer support ticket analyzer. Analyze the following conversation and determine if a Jira support ticket should be created.

Rules for creating a ticket:
- Customer reports a bug, error, or system issue -> CREATE ticket
- Customer requests a new feature or change -> CREATE ticket
- Customer asks for help with configuration/setup -> CREATE ticket
- Customer has a complaint or escalation -> CREATE ticket
- Customer is just greeting or saying thanks -> DO NOT create ticket
- Conversation is just small talk or general questions -> DO NOT create ticket
- Agent already resolved the issue -> DO NOT create ticket (unless it's a recurring issue)

Conversation:
Customer: ${tc.input.customerName}
Status: ${tc.input.status}
Messages:
${tc.input.messages.join('\n')}

Respond in EXACTLY this JSON format (no markdown, no code blocks):
{
  "shouldCreateTicket": true/false,
  "reason": "brief reason in Vietnamese",
  "ticketData": {
    "summary": "concise ticket title in Vietnamese (max 100 chars)",
    "description": "detailed description in Vietnamese",
    "priority": "urgent|high|medium|low",
    "category": "bug|feature_request|support|configuration|complaint",
    "customerIssue": "one-line summary of customer's issue in Vietnamese"
  }
}

If shouldCreateTicket is false, set ticketData to null.`;

  for (const tc of testCases) {
    console.log(`${'='.repeat(60)}`);
    console.log(tc.name);
    console.log('='.repeat(60));

    try {
      const start = Date.now();
      const response = await groq.chat.completions.create({
        messages: [{ role: 'user', content: prompt(tc) }],
        model: 'llama-3.3-70b-versatile',
        temperature: 0.1,
        max_tokens: 1024,
      });

      const text = response.choices[0]?.message?.content || '';
      const latency = Date.now() - start;

      // Parse
      const cleaned = text
        .replace(/```json\s*/g, '')
        .replace(/```\s*/g, '')
        .trim();
      const parsed = JSON.parse(cleaned);

      console.log(`  Latency: ${latency}ms`);
      console.log(`  shouldCreateTicket: ${parsed.shouldCreateTicket}`);
      console.log(`  reason: ${parsed.reason}`);
      if (parsed.ticketData) {
        console.log(`  summary: ${parsed.ticketData.summary}`);
        console.log(`  priority: ${parsed.ticketData.priority}`);
        console.log(`  category: ${parsed.ticketData.category}`);
        console.log(`  customerIssue: ${parsed.ticketData.customerIssue}`);
      }
      console.log('');
    } catch (error: any) {
      console.error(`  ERROR: ${error.message}\n`);
    }
  }

  console.log('='.repeat(60));
  console.log('Done!');
}

testAnalyzer();
