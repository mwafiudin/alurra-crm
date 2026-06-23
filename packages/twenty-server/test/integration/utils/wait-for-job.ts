import { Queue, QueueEvents } from 'bullmq';
import IORedis from 'ioredis';

import { type MessageQueue } from 'src/engine/core-modules/message-queue/message-queue.constants';
import { type MessageQueueJobData } from 'src/engine/core-modules/message-queue/interfaces/message-queue-job.interface';

import { getQueueRedisUrl } from './get-message-queues';
import { withRealTimers } from './with-real-timers';

// Enqueues a single job and resolves once the app's worker finishes it, using
// BullMQ's event-driven waitUntilFinished. Deterministic by construction: it
// awaits this exact job's terminal event instead of inferring completion from
// queue counts, and rejects if the job fails.
export const enqueueAndWaitForJob = async ({
  queueName,
  jobName,
  data = {},
}: {
  queueName: MessageQueue;
  jobName: string;
  data?: MessageQueueJobData;
}): Promise<void> =>
  withRealTimers(async () => {
    // QueueEvents needs its own blocking connection, separate from the queue.
    const queueConnection = new IORedis(getQueueRedisUrl(), {
      maxRetriesPerRequest: null,
    });
    const eventsConnection = new IORedis(getQueueRedisUrl(), {
      maxRetriesPerRequest: null,
    });
    const queue = new Queue(queueName, { connection: queueConnection });
    const queueEvents = new QueueEvents(queueName, {
      connection: eventsConnection,
    });

    try {
      await queueEvents.waitUntilReady();

      const job = await queue.add(jobName, data);

      await job.waitUntilFinished(queueEvents);
    } finally {
      await queueEvents.close();
      await queue.close();
      await Promise.all([queueConnection.quit(), eventsConnection.quit()]);
    }
  });
