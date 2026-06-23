import { MessageQueueDriverType } from 'src/engine/core-modules/message-queue/interfaces/message-queue-module-options.interface';

import { waitForQueueIdle } from './wait-for-queue-idle';

// Under the real BullMQ driver, async jobs from one suite keep running in the
// worker while the next suite starts its own (often DDL-heavy) work, which races
// on the shared workspace schema. Draining at every suite boundary keeps each
// suite's job side effects from leaking into the next one.
if (process.env.MESSAGE_QUEUE_TYPE === MessageQueueDriverType.BullMQ) {
  afterAll(async () => {
    await waitForQueueIdle();
  });
}
