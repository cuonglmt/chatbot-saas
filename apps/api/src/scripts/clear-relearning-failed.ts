/**
 * One-off unblock: remove retained FAILED jobs from the `relearning` Bull queue.
 * Before the removeOnFail:true fix, a failed `gap:<id>` job blocked its own jobId
 * from ever being re-enqueued — run this once after deploying the fix so the
 * stuck gaps get re-paired on the next scheduler tick.
 *
 *   npx ts-node -r tsconfig-paths/register apps/api/src/scripts/clear-relearning-failed.ts
 */
import Queue from 'bull';
import * as dotenv from 'dotenv';

async function main() {
  dotenv.config(); // same .env the app reads (REDIS_HOST/PORT/PASSWORD/DB)
  const queue = new Queue('relearning', {
    redis: {
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
      password: process.env.REDIS_PASSWORD || undefined,
      db: parseInt(process.env.REDIS_DB || '0', 10),
    },
  });
  const failed = await queue.getFailed(0, 1000);
  console.log(`Failed jobs in 'relearning': ${failed.length}`);
  for (const j of failed) {
    console.log(`  removing ${j.id} (${j.name}) — ${String(j.failedReason).slice(0, 80)}`);
    await j.remove();
  }
  const counts = await queue.getJobCounts();
  console.log('Queue counts now:', counts);
  await queue.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
