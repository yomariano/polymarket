import { logger } from './logger';

export enum CircuitState {
  CLOSED = 'CLOSED',     // Normal operation
  OPEN = 'OPEN',         // Failing, reject requests
  HALF_OPEN = 'HALF_OPEN' // Testing if service recovered
}

export interface CircuitBreakerConfig {
  failureThreshold: number;    // Number of failures before opening
  successThreshold: number;    // Number of successes to close from half-open
  timeout: number;             // Time in ms before trying half-open
  monitorInterval: number;     // Time window for failure counting
}

const DEFAULT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 5,
  successThreshold: 2,
  timeout: 30000,
  monitorInterval: 60000,
};

export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failures: number = 0;
  private successes: number = 0;
  private lastFailureTime: number = 0;
  private config: CircuitBreakerConfig;
  private name: string;

  constructor(name: string, config: Partial<CircuitBreakerConfig> = {}) {
    this.name = name;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === CircuitState.OPEN) {
      if (Date.now() - this.lastFailureTime >= this.config.timeout) {
        this.state = CircuitState.HALF_OPEN;
        logger.info(`Circuit ${this.name}: OPEN -> HALF_OPEN`);
      } else {
        throw new Error(`Circuit ${this.name} is OPEN`);
      }
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    if (this.state === CircuitState.HALF_OPEN) {
      this.successes++;
      if (this.successes >= this.config.successThreshold) {
        this.state = CircuitState.CLOSED;
        this.failures = 0;
        this.successes = 0;
        logger.info(`Circuit ${this.name}: HALF_OPEN -> CLOSED`);
      }
    } else {
      this.failures = 0;
    }
  }

  private onFailure(): void {
    this.failures++;
    this.lastFailureTime = Date.now();

    if (this.state === CircuitState.HALF_OPEN) {
      this.state = CircuitState.OPEN;
      this.successes = 0;
      logger.warn(`Circuit ${this.name}: HALF_OPEN -> OPEN`);
    } else if (this.failures >= this.config.failureThreshold) {
      this.state = CircuitState.OPEN;
      logger.warn(`Circuit ${this.name}: CLOSED -> OPEN (${this.failures} failures)`);
    }
  }

  getState(): CircuitState {
    return this.state;
  }

  reset(): void {
    this.state = CircuitState.CLOSED;
    this.failures = 0;
    this.successes = 0;
    logger.info(`Circuit ${this.name}: Reset to CLOSED`);
  }
}

/**
 * Manages multiple circuit breakers for different services
 */
export class CircuitBreakerRegistry {
  private breakers: Map<string, CircuitBreaker> = new Map();
  private defaultConfig: Partial<CircuitBreakerConfig>;

  constructor(defaultConfig: Partial<CircuitBreakerConfig> = {}) {
    this.defaultConfig = defaultConfig;
  }

  get(name: string): CircuitBreaker {
    if (!this.breakers.has(name)) {
      this.breakers.set(name, new CircuitBreaker(name, this.defaultConfig));
    }
    return this.breakers.get(name)!;
  }

  getStatus(): Record<string, CircuitState> {
    const status: Record<string, CircuitState> = {};
    this.breakers.forEach((breaker, name) => {
      status[name] = breaker.getState();
    });
    return status;
  }

  resetAll(): void {
    this.breakers.forEach(breaker => breaker.reset());
  }
}

/**
 * Health monitor for tracking overall system health
 */
export class HealthMonitor {
  private metrics: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    avgResponseTime: number;
    responseTimes: number[];
  } = {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    avgResponseTime: 0,
    responseTimes: [],
  };

  private maxSamples: number = 1000;

  recordSuccess(responseTimeMs: number): void {
    this.metrics.totalRequests++;
    this.metrics.successfulRequests++;
    this.addResponseTime(responseTimeMs);
  }

  recordFailure(responseTimeMs: number): void {
    this.metrics.totalRequests++;
    this.metrics.failedRequests++;
    this.addResponseTime(responseTimeMs);
  }

  private addResponseTime(ms: number): void {
    this.metrics.responseTimes.push(ms);
    if (this.metrics.responseTimes.length > this.maxSamples) {
      this.metrics.responseTimes.shift();
    }
    this.metrics.avgResponseTime =
      this.metrics.responseTimes.reduce((a, b) => a + b, 0) /
      this.metrics.responseTimes.length;
  }

  getSuccessRate(): number {
    if (this.metrics.totalRequests === 0) return 1;
    return this.metrics.successfulRequests / this.metrics.totalRequests;
  }

  getMetrics(): typeof this.metrics & { successRate: number } {
    return {
      ...this.metrics,
      successRate: this.getSuccessRate(),
    };
  }

  reset(): void {
    this.metrics = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      avgResponseTime: 0,
      responseTimes: [],
    };
  }
}
