import { type JobType, type Queue } from 'bullmq';

import { getMessageQueues } from './get-message-queues';
import { withRealTimers } from './with-real-timers';

const PENDING_JOB_STATUSES = [
  'wait',
  'active',
  'delayed',
  'prioritized',
  'waiting-children',
] as const satisfies JobType[];

type WaitForQueueIdleOptions = {
  timeoutMs?: number;
  idleMs?: number;
  pollMs?: number;
};

const getPendingCountByQueue = async (
  queues: Queue[],
): Promise<Record<string, number>> => {
  const entries = await Promise.all(
    queues.map(async (queue) => {
      const counts = await queue.getJobCounts(...PENDING_JOB_STATUSES);
      const pendingCount = PENDING_JOB_STATUSES.reduce(
        (sum, status) => sum + (counts[status] ?? 0),
        0,
      );

      return [queue.name, pendingCount] as const;
    }),
  );

  return Object.fromEntries(entries);
};

// Best-effort teardown drain: lets a suite's async jobs finish before the next
// suite runs so their side effects (often schema migrations) don't overlap on
// the shared workspace schema. This is the only place that infers progress from
// queue counts — assertion paths wait on their actual postcondition instead (see
// waitForWorkflowRun and enqueueAndWaitForJob). The idle settle window debounces
// the gap between a job finishing and its continuation being enqueued.
export const waitForQueueIdle = async ({
  timeoutMs = 30_000,
  idleMs = 250,
  pollMs = 25,
}: WaitForQueueIdleOptions = {}): Promise<void> =>
  withRealTimers(async () => {
    const { queues, close } = getMessageQueues();
    const deadline = Date.now() + timeoutMs;
    let idleSince: number | null = null;

    try {
      for (;;) {
        const pendingCountByQueue = await getPendingCountByQueue(queues);
        const totalPendingCount = Object.values(pendingCountByQueue).reduce(
          (total, count) => total + count,
          0,
        );

        if (totalPendingCount === 0) {
          idleSince ??= Date.now();

          if (Date.now() - idleSince >= idleMs) {
            break;
          }
        } else {
          idleSince = null;

          if (Date.now() >= deadline) {
            const stuckQueues = Object.entries(pendingCountByQueue)
              .filter(([, count]) => count > 0)
              .map(([queueName, count]) => `${queueName}=${count}`)
              .join(', ');

            throw new Error(
              `Queues did not become idle within ${timeoutMs}ms. Pending: ${stuckQueues}`,
            );
          }
        }

        await new Promise((resolve) => setTimeout(resolve, pollMs));
      }
    } finally {
      await close();
    }
  });
