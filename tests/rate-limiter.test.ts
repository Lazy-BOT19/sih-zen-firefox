import { describe, expect, it } from 'vitest';
import { HttpStatusError, RateLimitedQueue } from '../src/background/rate-limiter';

describe('RateLimitedQueue', () => {
  it('enforces spacing between sequential requests', async () => {
    const sleeps: number[] = [];
    let clock = 1000;
    const queue = new RateLimitedQueue({
      minIntervalMs: 500,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
    });

    const p1 = queue.enqueue('a', async () => {
      clock += 50;
      return 'res-a';
    });
    const p2 = queue.enqueue('b', async () => {
      clock += 50;
      return 'res-b';
    });

    expect(await Promise.all([p1, p2])).toEqual(['res-a', 'res-b']);
    expect(sleeps.length).toBe(1);
    expect(sleeps[0]).toBe(450);
  });

  it('deduplicates concurrent requests with the same key', async () => {
    let calls = 0;
    const queue = new RateLimitedQueue({ minIntervalMs: 0, sleep: async () => undefined });
    const [a, b] = await Promise.all([
      queue.enqueue('same', async () => {
        calls += 1;
        return 42;
      }),
      queue.enqueue('same', async () => {
        calls += 1;
        return 99;
      }),
    ]);

    expect(calls).toBe(1);
    expect(a).toBe(42);
    expect(b).toBe(42);
  });

  it('retries HTTP 429 with exponential backoff', async () => {
    const sleeps: number[] = [];
    let clock = 0;
    let attempts = 0;
    const queue = new RateLimitedQueue({
      minIntervalMs: 0,
      baseBackoffMs: 1000,
      maxRetries: 2,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
    });

    const res = await queue.enqueue('rl', async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new HttpStatusError(429, 'Too many requests');
      }
      return 'ok';
    });

    expect(res).toBe('ok');
    expect(attempts).toBe(3);
    expect(sleeps).toEqual([1000, 2000]);
  });

  it('enforces sliding window request caps per platform', async () => {
    const sleeps: number[] = [];
    let clock = 0;
    const queue = new RateLimitedQueue({
      minIntervalMs: 0,
      maxRequestsPerWindow: 2,
      windowMs: 1000,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
    });

    await Promise.all([
      queue.enqueue('k1', async () => {
        clock += 100;
        return 1;
      }),
      queue.enqueue('k2', async () => {
        clock += 100;
        return 2;
      }),
      queue.enqueue('k3', async () => {
        clock += 100;
        return 3;
      }),
    ]);

    // After t=0 and t=100 (window=1000), 3rd request at t=200 must wait 800ms.
    expect(sleeps).toEqual([800]);
  });

  it('respects header-driven rate-limit cooldown via reportRateLimit', async () => {
    const sleeps: number[] = [];
    let clock = 10_000;
    const queue = new RateLimitedQueue({
      minIntervalMs: 0,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
    });

    queue.reportRateLimit(1, 12_000);
    expect(queue.getCooldownRemainingMs()).toBe(2250);
    await queue.enqueue('after-header', async () => 'done');
    expect(sleeps).toEqual([2250]);
  });

  it('applies shared 429 cooldown to subsequent queued requests', async () => {
    const sleeps: number[] = [];
    let clock = 0;
    let firstAttempt = true;
    const queue = new RateLimitedQueue({
      minIntervalMs: 0,
      maxRetries: 0,
      baseBackoffMs: 5000,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
    });

    const p1 = queue
      .enqueue('r1', async () => {
        if (firstAttempt) {
          firstAttempt = false;
          throw new HttpStatusError(429, 'limited');
        }
        return 'ok';
      })
      .catch(() => 'failed');
    const p2 = queue.enqueue('r2', async () => 'second');

    expect(await Promise.all([p1, p2])).toEqual(['failed', 'second']);
    expect(sleeps).toEqual([5000]);
  });
});
