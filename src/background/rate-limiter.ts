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
  private maxRetries: number;
  private baseBackoffMs: number;
  private maxBackoffMs: number;
  private sleepFn: (ms: number) => Promise<void>;
  private nowFn: () => number;

  private queue: QueueTask<unknown>[] = [];
  private inFlight = new Map<string, Promise<unknown>>();
  private running = false;
  private lastRunAt = 0;

  constructor(options: RateLimiterOptions = {}) {
    this.minIntervalMs = options.minIntervalMs ?? 1500;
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

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      while (this.queue.length > 0) {
        const task = this.queue.shift()!;
        const elapsed = this.nowFn() - this.lastRunAt;
        if (this.lastRunAt > 0 && elapsed < this.minIntervalMs) {
          await this.sleepFn(this.minIntervalMs - elapsed);
        }

        try {
          this.lastRunAt = this.nowFn();
          const result = await task.run();
          this.inFlight.delete(task.key);
          task.resolve(result);
        } catch (err) {
          const isRateLimit = err instanceof HttpStatusError && err.status === 429;
          if (isRateLimit && task.attempts < this.maxRetries) {
            task.attempts += 1;
            const backoff =
              err.retryAfterMs !== null
                ? Math.min(this.maxBackoffMs, err.retryAfterMs)
                : Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** (task.attempts - 1));
            await this.sleepFn(backoff);
            this.queue.unshift(task);
          } else {
            this.inFlight.delete(task.key);
            task.reject(err);
          }
        }
      }
    } finally {
      this.running = false;
    }
  }
}
