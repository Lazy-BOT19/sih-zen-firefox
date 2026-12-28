export class HttpStatusError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | null;

  constructor(status: number, message: string, retryAfterMs: number | null = null) {
    super(message);
    this.name = 'HttpStatusError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export interface RateLimiterOptions {
  minIntervalMs?: number;
  maxRequestsPerWindow?: number;
  windowMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

interface QueueTask<T> {
  key: string;
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
  attempts: number;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export class RateLimitedQueue {
  private minIntervalMs: number;
  private maxRequestsPerWindow: number | null;
  private windowMs: number | null;
  private maxRetries: number;
  private baseBackoffMs: number;
  private maxBackoffMs: number;
  private sleepFn: (ms: number) => Promise<void>;
  private nowFn: () => number;

  private queue: QueueTask<unknown>[] = [];
  private inFlight = new Map<string, Promise<unknown>>();
  private running = false;
  private lastRunAt = 0;
  private cooldownUntil = 0;
  private requestTimestamps: number[] = [];

  constructor(options: RateLimiterOptions = {}) {
    this.minIntervalMs = options.minIntervalMs ?? 1500;
    this.maxRequestsPerWindow =
      typeof options.maxRequestsPerWindow === 'number' && options.maxRequestsPerWindow > 0
        ? options.maxRequestsPerWindow
        : null;
    this.windowMs =
      typeof options.windowMs === 'number' && options.windowMs > 0 ? options.windowMs : null;
    this.maxRetries = options.maxRetries ?? 3;
    this.baseBackoffMs = options.baseBackoffMs ?? 2000;
    this.maxBackoffMs = options.maxBackoffMs ?? 60_000;
    this.sleepFn = options.sleep ?? defaultSleep;
    this.nowFn = options.now ?? Date.now;
  }

  setMinInterval(ms: number): void {
    this.minIntervalMs = Math.max(0, ms);
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  getCooldownRemainingMs(): number {
    return Math.max(0, this.cooldownUntil - this.nowFn());
  }

  /**
   * Synchronize queue cooldown with platform response headers (e.g. X-RateLimit-Remaining / Reset).
   */
  reportRateLimit(remaining: number | null, resetAtMs: number | null): void {
    if (remaining !== null && remaining <= 1 && resetAtMs !== null) {
      const target = resetAtMs + 250;
      if (target > this.nowFn()) {
        this.cooldownUntil = Math.max(this.cooldownUntil, target);
      }
    }
  }

  clear(): void {
    const pending = this.queue.splice(0, this.queue.length);
    for (const task of pending) {
      this.inFlight.delete(task.key);
      task.reject(new Error('Queue cleared'));
    }
  }

  enqueue<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const promise = new Promise<T>((resolve, reject) => {
      this.queue.push({
        key,
        run: fn,
        resolve: resolve as (value: unknown) => void,
        reject,
        attempts: 0,
      });
    });

    this.inFlight.set(key, promise);
    void this.drain();
    return promise;
  }

  private pruneTimestamps(now: number): void {
    if (!this.windowMs) return;
    const cutoff = now - this.windowMs;
    while (this.requestTimestamps.length > 0 && this.requestTimestamps[0] <= cutoff) {
      this.requestTimestamps.shift();
    }
  }

  private async waitForSlot(): Promise<void> {
    while (true) {
      const now = this.nowFn();
      if (this.cooldownUntil > now) {
        await this.sleepFn(this.cooldownUntil - now);
        continue;
      }

      if (this.maxRequestsPerWindow && this.windowMs) {
        this.pruneTimestamps(now);
        if (this.requestTimestamps.length >= this.maxRequestsPerWindow) {
          const oldest = this.requestTimestamps[0];
          const waitMs = Math.max(1, oldest + this.windowMs - now);
          await this.sleepFn(waitMs);
          continue;
        }
      }

      const elapsed = now - this.lastRunAt;
      if (this.lastRunAt > 0 && elapsed < this.minIntervalMs) {
        await this.sleepFn(this.minIntervalMs - elapsed);
        continue;
      }

      return;
    }
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      while (this.queue.length > 0) {
        const task = this.queue.shift()!;
        await this.waitForSlot();

        try {
          const runAt = this.nowFn();
          this.lastRunAt = runAt;
          if (this.maxRequestsPerWindow && this.windowMs) {
            this.pruneTimestamps(runAt);
            this.requestTimestamps.push(runAt);
          }
          const result = await task.run();
          this.inFlight.delete(task.key);
          task.resolve(result);
        } catch (err) {
          const isRateLimit = err instanceof HttpStatusError && err.status === 429;
          if (isRateLimit) {
            const backoff =
              err.retryAfterMs !== null
                ? Math.min(this.maxBackoffMs, err.retryAfterMs)
                : Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** task.attempts);
            // Shared cooldown prevents subsequent queued tasks from immediately hitting 429.
            this.cooldownUntil = Math.max(this.cooldownUntil, this.nowFn() + backoff);

            if (task.attempts < this.maxRetries) {
              task.attempts += 1;
              this.queue.unshift(task);
              continue;
            }
          }
          this.inFlight.delete(task.key);
          task.reject(err);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
