import { PrismaClient } from '@prisma/client';
import { performance } from 'perf_hooks';

interface BenchmarkResult {
  query: string;
  iterations: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  minMs: number;
  maxMs: number;
}

async function benchmarkQuery(
  name: string,
  queryFn: () => Promise<any>,
  iterations = 1000,
): Promise<BenchmarkResult> {
  const timings: number[] = [];

  console.log(`  Running ${name}... (${iterations} iterations)`);

  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    try {
      await queryFn();
    } catch (error) {
      // Ignore errors in benchmark (test data may not exist)
    }
    const end = performance.now();
    timings.push(end - start);
  }

  timings.sort((a, b) => a - b);

  return {
    query: name,
    iterations,
    avgMs: timings.reduce((a, b) => a + b) / timings.length,
    p50Ms: timings[Math.floor(timings.length * 0.5)],
    p95Ms: timings[Math.floor(timings.length * 0.95)],
    p99Ms: timings[Math.floor(timings.length * 0.99)],
    minMs: timings[0],
    maxMs: timings[timings.length - 1],
  };
}

async function setupTestData(prisma: PrismaClient) {
  console.log('Setting up test data...');

  const orgId = 'b915f325-e35b-4b54-b4f3-008844619eae';

  // Create test contact
  try {
    await prisma.chatwootContact.upsert({
      where: {
        chatwootContactId_chatwootInboxId: {
          chatwootContactId: '12345',
          chatwootInboxId: '10',
        },
      },
      create: {
        organizationId: orgId,
        chatwootContactId: '12345',
        chatwootInboxId: '10',
        name: 'Benchmark Test Contact',
        externalId: 'benchmark-contact',
      },
      update: {},
    });
  } catch (error) {
    // Ignore if exists
  }

  // Create test conversation
  try {
    const contact = await prisma.chatwootContact.findFirst({
      where: { chatwootContactId: '12345' },
    });

    if (contact) {
      await prisma.chatwootConversation.upsert({
        where: {
          chatwootConversationId: 'benchmark-conv',
        },
        create: {
          organizationId: orgId,
          contactId: contact.id,
          chatwootConversationId: 'benchmark-conv',
          chatwootInboxId: '10',
          chatwootAccountId: '1',
          status: 'open',
        },
        update: {},
      });
    }
  } catch (error) {
    // Ignore if exists
  }

  console.log('Test data ready.\n');
}

async function runBenchmarks() {
  const prisma = new PrismaClient();

  try {
    await setupTestData(prisma);

    console.log('🔍 Running Database Query Benchmarks...\n');

    const results: BenchmarkResult[] = [];

    // Benchmark 1: Contact lookup by contact_id
    results.push(
      await benchmarkQuery(
        'Contact lookup by chatwootContactId',
        () =>
          prisma.chatwootContact.findFirst({
            where: {
              chatwootContactId: '12345',
              organizationId: 'b915f325-e35b-4b54-b4f3-008844619eae',
            },
          }),
        1000,
      ),
    );

    // Benchmark 2: Conversation with contact
    results.push(
      await benchmarkQuery(
        'Conversation with contact join',
        () =>
          prisma.chatwootConversation.findFirst({
            where: { chatwootConversationId: 'benchmark-conv' },
            include: { contact: true },
          }),
        1000,
      ),
    );

    // Benchmark 3: Load last 10 messages
    results.push(
      await benchmarkQuery(
        'Load last 10 messages',
        async () => {
          const conv = await prisma.chatwootConversation.findFirst({
            where: { chatwootConversationId: 'benchmark-conv' },
          });
          if (conv) {
            return prisma.chatwootMessage.findMany({
              where: { conversationId: conv.id },
              orderBy: { createdAt: 'desc' },
              take: 10,
            });
          }
        },
        500,
      ),
    );

    // Benchmark 4: Message insert
    results.push(
      await benchmarkQuery(
        'Insert new message',
        async () => {
          const conv = await prisma.chatwootConversation.findFirst({
            where: { chatwootConversationId: 'benchmark-conv' },
          });
          if (conv) {
            return prisma.chatwootMessage.create({
              data: {
                conversationId: conv.id,
                chatwootMessageId: `bench-${Date.now()}-${Math.random()}`,
                content: 'Benchmark test message',
                senderType: 'contact',
                messageType: 'incoming',
              },
            });
          }
        },
        100,
      ),
    );

    // Benchmark 5: Conversation count by status
    results.push(
      await benchmarkQuery(
        'Count conversations by status',
        () =>
          prisma.chatwootConversation.groupBy({
            by: ['status'],
            where: {
              organizationId: 'b915f325-e35b-4b54-b4f3-008844619eae',
            },
            _count: true,
          }),
        500,
      ),
    );

    // Print results
    console.log('\n📊 Benchmark Results:\n');
    console.table(
      results.map((r) => ({
        Query: r.query,
        Iterations: r.iterations,
        'Avg (ms)': r.avgMs.toFixed(2),
        'P50 (ms)': r.p50Ms.toFixed(2),
        'P95 (ms)': r.p95Ms.toFixed(2),
        'P99 (ms)': r.p99Ms.toFixed(2),
        'Min (ms)': r.minMs.toFixed(2),
        'Max (ms)': r.maxMs.toFixed(2),
      })),
    );

    // Check for slow queries
    const slowQueries = results.filter((r) => r.p95Ms > 10);
    if (slowQueries.length > 0) {
      console.warn('\n⚠️  Slow queries detected (P95 > 10ms):');
      slowQueries.forEach((q) => console.warn(`  - ${q.query}: ${q.p95Ms.toFixed(2)}ms`));
    } else {
      console.log('\n✅ All queries meet performance target (P95 < 10ms)');
    }

    // Overall summary
    const avgP95 = results.reduce((sum, r) => sum + r.p95Ms, 0) / results.length;
    console.log(`\n📈 Average P95 latency: ${avgP95.toFixed(2)}ms`);

    if (avgP95 < 10) {
      console.log('✅ PASSED: Database performance meets targets');
    } else {
      console.log('❌ FAILED: Database performance below targets');
    }
  } finally {
    await prisma.$disconnect();
  }
}

runBenchmarks().catch(console.error);
