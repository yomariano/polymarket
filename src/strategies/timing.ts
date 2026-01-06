import { logger } from '../utils/logger';

/**
 * Timing-aware order execution strategies
 *
 * In arbitrage, timing is everything. These utilities help:
 * 1. Detect stale prices that might lead to failed trades
 * 2. Estimate if we can execute before prices change
 * 3. Adjust position sizes based on latency
 */

export interface TimingConfig {
  maxOrderAgeMs: number;      // Don't act on prices older than this
  expectedExecutionMs: number; // Expected time to execute trade
  safetyMarginMs: number;      // Extra buffer for network jitter
}

export const DEFAULT_TIMING: TimingConfig = {
  maxOrderAgeMs: 500,         // 500ms - prices can be stale after this
  expectedExecutionMs: 100,    // 100ms to submit and confirm
  safetyMarginMs: 50,          // 50ms safety buffer
};

export class TimingAnalyzer {
  private config: TimingConfig;
  private latencyHistory: number[] = [];

  constructor(config: TimingConfig = DEFAULT_TIMING) {
    this.config = config;
  }

  /**
   * Check if price data is fresh enough to act on
   */
  isPriceFresh(priceTimestamp: Date): boolean {
    const age = Date.now() - priceTimestamp.getTime();
    return age < this.config.maxOrderAgeMs;
  }

  /**
   * Estimate probability of successful execution
   * based on current latency and price freshness
   */
  estimateSuccessProbability(
    priceAge: number,
    currentLatency: number
  ): number {
    const totalTime = priceAge + currentLatency + this.config.safetyMarginMs;

    // Simple model: probability decreases as total time increases
    // Beyond 500ms, assume high probability of price change
    if (totalTime > 500) return 0.1;
    if (totalTime > 300) return 0.5;
    if (totalTime > 150) return 0.8;
    return 0.95;
  }

  /**
   * Record latency measurement for analysis
   */
  recordLatency(latencyMs: number): void {
    this.latencyHistory.push(latencyMs);
    if (this.latencyHistory.length > 1000) {
      this.latencyHistory.shift();
    }
  }

  /**
   * Get recommended position size multiplier based on timing confidence
   */
  getPositionSizeMultiplier(priceAge: number, latency: number): number {
    const successProb = this.estimateSuccessProbability(priceAge, latency);

    // Scale position size with confidence
    // Low confidence = smaller position to reduce risk
    return Math.max(0.1, successProb);
  }

  /**
   * Should we attempt this trade given timing conditions?
   */
  shouldAttemptTrade(
    priceAge: number,
    expectedProfit: number,
    latency: number
  ): { attempt: boolean; reason: string } {
    if (!this.isPriceFresh(new Date(Date.now() - priceAge))) {
      return { attempt: false, reason: 'Price data too stale' };
    }

    const successProb = this.estimateSuccessProbability(priceAge, latency);
    const expectedValue = expectedProfit * successProb;

    // Only trade if expected value after timing risk is positive
    if (expectedValue < 0.001) {
      return {
        attempt: false,
        reason: `Low expected value after timing risk: $${expectedValue.toFixed(4)}`
      };
    }

    return { attempt: true, reason: 'Timing acceptable' };
  }

  /**
   * Log timing analysis for debugging
   */
  logAnalysis(priceAge: number, latency: number, profit: number): void {
    const successProb = this.estimateSuccessProbability(priceAge, latency);
    const decision = this.shouldAttemptTrade(priceAge, profit, latency);

    logger.debug('Timing Analysis:', {
      priceAgeMs: priceAge,
      latencyMs: latency,
      successProbability: `${(successProb * 100).toFixed(1)}%`,
      expectedProfit: `$${profit.toFixed(4)}`,
      adjustedProfit: `$${(profit * successProb).toFixed(4)}`,
      decision: decision.attempt ? 'TRADE' : 'SKIP',
      reason: decision.reason,
    });
  }
}

/**
 * Calculate optimal number of parallel requests
 * More parallelism = more data but higher server load
 */
export function getOptimalParallelism(avgLatencyMs: number): number {
  // At low latency, we can afford more parallel requests
  if (avgLatencyMs < 50) return 20;
  if (avgLatencyMs < 100) return 10;
  if (avgLatencyMs < 200) return 5;
  return 3;
}
