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
    let attempts = 0;
    const queue = new RateLimitedQueue({
      minIntervalMs: 0,
      baseBackoffMs: 1000,
      maxRetries: 2,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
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
});
