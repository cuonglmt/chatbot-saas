import { GoogleGenerativeAI } from '@google/generative-ai';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const apiKey = process.env.GEMINI_API_KEY || '';

async function testGeminiAnalyzer() {
  console.log('=== Test Gemini Conversation Analyzer ===\n');

  if (!apiKey || apiKey === 'your-gemini-api-key-here') {
    console.error('GEMINI_API_KEY not set in .env');
    return;
  }

  console.log(`API Key: ${apiKey.substring(0, 10)}...`);

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

  // Test cases
  const testCases = [
    {
      name: 'Case 1: Customer reports a bug',
      conversation: {
        customerName: 'Nguyen Van A',
        status: 'open',
        messages: [
          { senderType: 'contact', content: 'Xin chao, toi gap loi khi dang nhap he thong Helix' },
          { senderType: 'agent', content: 'Chao anh, anh co the mo ta loi cu the khong a?' },
          {
            senderType: 'contact',
            content:
              'Man hinh bao "403 Forbidden" khi toi dang nhap bang tai khoan admin. Loi nay xay ra tu sang nay.',
          },
          {
            senderType: 'contact',
            content: 'Team toi co 5 nguoi deu khong dang nhap duoc, anh ho tro gap nhe.',
          },
        ],
      },
    },
    {
      name: 'Case 2: Customer just saying thanks',
      conversation: {
        customerName: 'Tran Thi B',
        status: 'resolved',
        messages: [
          { senderType: 'contact', content: 'Cam on anh da ho tro, moi thu da ok roi.' },
          { senderType: 'agent', content: 'Da, khong co gi chi. Chuc chi mot ngay tot lanh!' },
        ],
      },
    },
    {
      name: 'Case 3: Feature request',
      conversation: {
        customerName: 'Le Van C',
        status: 'open',
        messages: [
          {
            senderType: 'contact',
            content: 'Toi muon yeu cau them chuc nang export bao cao ra file Excel hang thang',
          },
          {
            senderType: 'agent',
            content: 'Da tiep nhan yeu cau cua anh. Anh can export nhung truong nao a?',
          },
          {
            senderType: 'contact',
            content:
              'Can export: ten khach hang, so luong don hang, doanh thu, thoi gian giao hang. Format Excel .xlsx nhe.',
          },
        ],
      },
    },
    {
      name: 'Case 4: Greeting only',
      conversation: {
        customerName: 'Pham D',
        status: 'open',
        messages: [{ senderType: 'contact', content: 'Xin chao' }],
      },
    },
  ];

  for (const tc of testCases) {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`${tc.name}`);
    console.log('='.repeat(60));

    const messageHistory = tc.conversation.messages
      .map((m) => `[${m.senderType}] ${m.content}`)
      .join('\n');

    const prompt = `You are a customer support ticket analyzer. Analyze the following conversation and determine if a Jira support ticket should be created.

Rules for creating a ticket:
- Customer reports a bug, error, or system issue -> CREATE ticket
- Customer requests a new feature or change -> CREATE ticket
- Customer asks for help with configuration/setup -> CREATE ticket
- Customer has a complaint or escalation -> CREATE ticket
- Customer is just greeting or saying thanks -> DO NOT create ticket
- Conversation is just small talk or general questions -> DO NOT create ticket
- Agent already resolved the issue -> DO NOT create ticket (unless it's a recurring issue)

Conversation:
Customer: ${tc.conversation.customerName}
Status: ${tc.conversation.status}
Messages:
${messageHistory}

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

    try {
      const start = Date.now();
      const result = await model.generateContent(prompt);
      const text = result.response.text();
      const latency = Date.now() - start;

      console.log(`\nRaw response (${latency}ms):`);
      console.log(text);

      // Parse
      const cleaned = text
        .replace(/```json\s*/g, '')
        .replace(/```\s*/g, '')
        .trim();
      const parsed = JSON.parse(cleaned);

      console.log(`\nParsed result:`);
      console.log(`  shouldCreateTicket: ${parsed.shouldCreateTicket}`);
      console.log(`  reason: ${parsed.reason}`);
      if (parsed.ticketData) {
        console.log(`  summary: ${parsed.ticketData.summary}`);
        console.log(`  priority: ${parsed.ticketData.priority}`);
        console.log(`  category: ${parsed.ticketData.category}`);
      }
    } catch (error: any) {
      console.error(`ERROR: ${error.message}`);
    }

    // Rate limit delay
    await new Promise((r) => setTimeout(r, 1000));
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log('All tests completed!');
  console.log('='.repeat(60));
}

testGeminiAnalyzer();
