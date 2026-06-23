import { Queue } from 'bullmq';
import IORedis from 'ioredis';

import { MessageQueue } from 'src/engine/core-modules/message-queue/message-queue.constants';

export type MessageQueueHandles = {
  queues: Queue[];
  close: () => Promise<void>;
};

export const getQueueRedisUrl = (): string => {
  const redisUrl = process.env.REDIS_QUEUE_URL ?? process.env.REDIS_URL;

  if (!redisUrl) {
    throw new Error('REDIS_QUEUE_URL or REDIS_URL must be defined');
  }

  return redisUrl;
};

export const getMessageQueues = (): MessageQueueHandles => {
  const connection = new IORedis(getQueueRedisUrl(), {
    maxRetriesPerRequest: null,
  });
  const queues = Object.values(MessageQueue).map(
    (queueName) => new Queue(queueName, { connection }),
  );

  return {
    queues,
    close: async () => {
      try {
        await Promise.all(queues.map((queue) => queue.close()));
      } finally {
        await connection.quit();
      }
    },
  };
};
