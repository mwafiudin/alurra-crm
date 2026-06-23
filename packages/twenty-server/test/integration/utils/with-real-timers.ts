// Integration tests run with jest fake timers enabled globally, which freezes
// setTimeout and the BullMQ event loop. Any real wall-clock waiting (polling a
// postcondition, awaiting a BullMQ job event) must run under real timers, so
// callers wrap that section here and the prior timer mode is restored after.
//
// getRealSystemTime throws unless modern fake timers are installed, which makes
// it a reliable probe: it returns true only while fake timers are active and
// leaves real-timer tests untouched. (isMockFunction(setTimeout) does not work —
// modern fake timers are backed by @sinonjs, not jest mock functions.)
const areFakeTimersActive = (): boolean => {
  if (typeof jest === 'undefined') {
    return false;
  }

  try {
    jest.getRealSystemTime();

    return true;
  } catch {
    return false;
  }
};

export const withRealTimers = async <TResult>(
  run: () => Promise<TResult>,
): Promise<TResult> => {
  const shouldRestoreFakeTimers = areFakeTimersActive();

  if (shouldRestoreFakeTimers) {
    jest.useRealTimers();
  }

  try {
    return await run();
  } finally {
    if (shouldRestoreFakeTimers) {
      jest.useFakeTimers();
    }
  }
};
