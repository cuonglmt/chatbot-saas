import * as Bull from 'bull';
import { performance } from 'perf_hooks';

interface ThroughputResult {
  testName: string;
  jobsEnqueued: number;
  jobsProcessed: number;
  totalDurationMs: number;
  enqueueRate: number;
  processRate: number;
  avgProcessTimeMs: number;
  p95ProcessTimeMs: number;
}

async function testQueueThroughput(
  testName: string,
  jobCount: number,
  concurrency: number = 10,
  processingTimeMs: number = 100,
): Promise<ThroughputResult> {
  console.log(`\n🧪 ${testName}`);
  console.log(
    `   Jobs: ${jobCount}, Concurrency: ${concurrency}, Processing: ${processingTimeMs}ms`,
  );

  const queue = new Bull('test-throughput-queue', {
    redis: {
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379'),
    },
  });

  // Clean queue
  await queue.empty();
  await queue.clean(0, 'completed');
  await queue.clean(0, 'failed');

  const processTimes: number[] = [];
  let processedCount = 0;

  // Set up processor
  queue.process(concurrency, async (job) => {
    const start = performance.now();

    // Simulate processing
    await new Promise((resolve) => setTimeout(resolve, processingTimeMs));

    const duration = performance.now() - start;
    processTimes.push(duration);
    processedCount++;

    if (processedCount % 1000 === 0) {
      process.stdout.write(`\r   Processed: ${processedCount}/${jobCount}`);
    }
  });

  // Enqueue jobs
  const enqueueStart = performance.now();

  const jobs = [];
  for (let i = 0; i < jobCount; i++) {
    jobs.push(
      queue.add({
        messageId: i,
        content: `Test message ${i}`,
      }),
    );
  }
  await Promise.all(jobs);

  const enqueueEnd = performance.now();
  const enqueueDuration = enqueueEnd - enqueueStart;

  console.log(`\r   ✓ Enqueued ${jobCount} jobs in ${(enqueueDuration / 1000).toFixed(2)}s`);

  // Wait for processing to complete
  await queue.whenCurrentJobsFinished();

  const totalDuration = performance.now() - enqueueStart;

  // Calculate metrics
  processTimes.sort((a, b) => a - b);
  const avgProcessTime = processTimes.reduce((a, b) => a + b, 0) / processTimes.length;
  const p95ProcessTime = processTimes[Math.floor(processTimes.length * 0.95)];

  const result: ThroughputResult = {
    testName,
    jobsEnqueued: jobCount,
    jobsProcessed: processedCount,
    totalDurationMs: totalDuration,
    enqueueRate: (jobCount / enqueueDuration) * 1000,
    processRate: (processedCount / totalDuration) * 1000,
    avgProcessTimeMs: avgProcessTime,
    p95ProcessTimeMs: p95ProcessTime,
  };

  console.log(`   ✓ Completed in ${(totalDuration / 1000).toFixed(2)}s`);
  console.log(`   → Enqueue rate: ${result.enqueueRate.toFixed(0)} jobs/sec`);
  console.log(`   → Process rate: ${result.processRate.toFixed(0)} jobs/sec`);

  await queue.close();

  return result;
}

async function runThroughputTests() {
  console.log('🚀 Redis Queue Throughput Tests\n');
  console.log('Testing Bull queue performance with various scenarios...\n');

  const results: ThroughputResult[] = [];

  try {
    // Test 1: Burst load (1000 jobs, quick processing)
    results.push(await testQueueThroughput('Test 1: Burst Load', 1000, 10, 50));

    // Test 2: Sustained load (5000 jobs, typical processing)
    results.push(await testQueueThroughput('Test 2: Sustained Load', 5000, 10, 100));

    // Test 3: High concurrency (10000 jobs, more workers)
    results.push(await testQueueThroughput('Test 3: High Concurrency', 10000, 20, 100));

    // Print summary table
    console.log('\n\n📊 Test Summary:\n');
    console.table(
      results.map((r) => ({
        Test: r.testName,
        Jobs: r.jobsEnqueued,
        'Enqueue/sec': r.enqueueRate.toFixed(0),
        'Process/sec': r.processRate.toFixed(0),
        'Process/min': (r.processRate * 60).toFixed(0),
        'Avg Time (ms)': r.avgProcessTimeMs.toFixed(2),
        'P95 Time (ms)': r.p95ProcessTimeMs.toFixed(2),
      })),
    );

    // Validate against targets
    console.log('\n🎯 Target Validation:\n');

    const targetProcessRatePerMin = 1000;
    const allTestsPassed = results.every((r) => r.processRate * 60 >= targetProcessRatePerMin);

    results.forEach((r) => {
      const processRatePerMin = r.processRate * 60;
      const passed = processRatePerMin >= targetProcessRatePerMin;
      const status = passed ? '✅' : '❌';
      console.log(
        `  ${status} ${r.testName}: ${processRatePerMin.toFixed(0)}/min (target: ${targetProcessRatePerMin}/min)`,
      );
    });

    if (allTestsPassed) {
      console.log('\n✅ PASSED: All tests meet throughput target (>1000 jobs/min)');
    } else {
      console.log('\n❌ FAILED: Some tests below throughput target');
      console.log('\n💡 Recommendations:');
      console.log('  - Increase worker concurrency');
      console.log('  - Optimize job processing logic');
      console.log('  - Consider Redis tuning (maxmemory, eviction policy)');
    }
  } catch (error) {
    console.error('\n❌ Test failed:', error);
    throw error;
  }
}

runThroughputTests()
  .then(() => {
    console.log('\n✅ Throughput tests complete');
    process.exit(0);
  })
  .catch((error) => {
    console.error('❌ Tests failed:', error);
    process.exit(1);
  });
