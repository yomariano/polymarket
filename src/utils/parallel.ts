import { logger } from './logger';

export interface TaskResult<T> {
  success: boolean;
  data?: T;
  error?: Error;
  duration: number;
  taskId: string;
}

export interface ParallelConfig {
  maxConcurrency: number;
  timeoutMs: number;
  retryAttempts: number;
  retryDelayMs: number;
}

const DEFAULT_CONFIG: ParallelConfig = {
  maxConcurrency: 10,
  timeoutMs: 5000,
  retryAttempts: 2,
  retryDelayMs: 100,
};

/**
 * Execute multiple async tasks in parallel with concurrency control
 */
export async function parallelExecute<T, R>(
  items: T[],
  processor: (item: T, index: number) => Promise<R>,
  config: Partial<ParallelConfig> = {}
): Promise<TaskResult<R>[]> {
  const opts = { ...DEFAULT_CONFIG, ...config };
  const results: TaskResult<R>[] = [];
  const queue = [...items.map((item, index) => ({ item, index }))];
  const active: Promise<void>[] = [];

  async function processItem(item: T, index: number): Promise<TaskResult<R>> {
    const startTime = Date.now();
    const taskId = `task-${index}`;

    for (let attempt = 0; attempt <= opts.retryAttempts; attempt++) {
      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('Task timeout')), opts.timeoutMs);
        });

        const data = await Promise.race([
          processor(item, index),
          timeoutPromise,
        ]);

        return {
          success: true,
          data,
          duration: Date.now() - startTime,
          taskId,
        };
      } catch (error) {
        if (attempt < opts.retryAttempts) {
          await sleep(opts.retryDelayMs * (attempt + 1));
          continue;
        }
        return {
          success: false,
          error: error as Error,
          duration: Date.now() - startTime,
          taskId,
        };
      }
    }

    return {
      success: false,
      error: new Error('Max retries exceeded'),
      duration: Date.now() - startTime,
      taskId,
    };
  }

  while (queue.length > 0 || active.length > 0) {
    while (active.length < opts.maxConcurrency && queue.length > 0) {
      const { item, index } = queue.shift()!;
      const promise = processItem(item, index).then(result => {
        results[index] = result;
        active.splice(active.indexOf(promise), 1);
      });
      active.push(promise);
    }

    if (active.length > 0) {
      await Promise.race(active);
    }
  }

  return results;
}

/**
 * Execute multiple independent async functions in parallel
 */
export async function parallelRun<T extends Record<string, () => Promise<unknown>>>(
  tasks: T,
  config: Partial<ParallelConfig> = {}
): Promise<{ [K in keyof T]: TaskResult<Awaited<ReturnType<T[K]>>> }> {
  const opts = { ...DEFAULT_CONFIG, ...config };
  const entries = Object.entries(tasks);
  const results: Record<string, TaskResult<unknown>> = {};

  await Promise.all(
    entries.map(async ([key, fn]) => {
      const startTime = Date.now();

      for (let attempt = 0; attempt <= opts.retryAttempts; attempt++) {
        try {
          const timeoutPromise = new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error('Task timeout')), opts.timeoutMs);
          });

          const data = await Promise.race([fn(), timeoutPromise]);

          results[key] = {
            success: true,
            data,
            duration: Date.now() - startTime,
            taskId: key,
          };
          return;
        } catch (error) {
          if (attempt < opts.retryAttempts) {
            await sleep(opts.retryDelayMs * (attempt + 1));
            continue;
          }
          results[key] = {
            success: false,
            error: error as Error,
            duration: Date.now() - startTime,
            taskId: key,
          };
        }
      }
    })
  );

  return results as { [K in keyof T]: TaskResult<Awaited<ReturnType<T[K]>>> };
}

/**
 * Batch items into chunks for processing
 */
export function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Rate limiter for API calls
 */
export class RateLimiter {
  private tokens: number;
  private lastRefill: number;
  private readonly maxTokens: number;
  private readonly refillRate: number; // tokens per second

  constructor(maxTokens: number, refillRate: number) {
    this.maxTokens = maxTokens;
    this.tokens = maxTokens;
    this.refillRate = refillRate;
    this.lastRefill = Date.now();
  }

  async acquire(): Promise<void> {
    this.refill();

    while (this.tokens < 1) {
      const waitTime = (1 / this.refillRate) * 1000;
      await sleep(waitTime);
      this.refill();
    }

    this.tokens -= 1;
  }

  private refill(): void {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.maxTokens, this.tokens + elapsed * this.refillRate);
    this.lastRefill = now;
  }
}
