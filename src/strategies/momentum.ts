import { BaseStrategy, StrategyConfig } from './base';
import { Market, MarketPrices, ArbitrageOpportunity } from '../types';
import { logger } from '../utils/logger';

interface PriceHistory {
  price: number;
  timestamp: number;
}

export class MomentumStrategy extends BaseStrategy {
  private priceHistory: Map<string, PriceHistory[]> = new Map();
  private windowMs: number;
  private momentumThreshold: number;
  private maxHistoryLength: number = 100;

  constructor(config: Partial<StrategyConfig> & { windowMs?: number; momentumThreshold?: number } = {}) {
    super({ name: 'momentum', priority: 3, ...config });
    this.windowMs = config.windowMs ?? 60000; // 1 minute window
    this.momentumThreshold = config.momentumThreshold ?? 0.05; // 5% move
  }

  analyze(market: Market, prices: MarketPrices): ArbitrageOpportunity[] {
    const opportunities: ArbitrageOpportunity[] = [];
    const now = Date.now();

    for (const outcome of prices.outcomes) {
      const key = `${market.id}-${outcome.tokenId}`;

      // Update price history
      if (!this.priceHistory.has(key)) {
        this.priceHistory.set(key, []);
      }

      const history = this.priceHistory.get(key)!;
      history.push({ price: outcome.midPrice, timestamp: now });

      // Trim old entries
      while (history.length > 0 && now - history[0].timestamp > this.windowMs) {
        history.shift();
      }

      if (history.length > this.maxHistoryLength) {
        history.shift();
      }

      // Need at least 2 data points
      if (history.length < 2) continue;

      // Calculate momentum
      const oldestPrice = history[0].price;
      const currentPrice = outcome.midPrice;
      const momentum = (currentPrice - oldestPrice) / oldestPrice;

      // Strong upward momentum - potential continuation
      if (momentum > this.momentumThreshold && currentPrice < 0.85) {
        opportunities.push({
          type: 'binary_spread',
          market,
          description: `Momentum UP on ${outcome.outcome}: ${(momentum * 100).toFixed(1)}% in ${this.windowMs / 1000}s`,
          expectedProfit: momentum * 0.5, // Conservative estimate
          profitPercentage: momentum * 50,
          tokens: [
            {
              tokenId: outcome.tokenId,
              outcome: outcome.outcome,
              action: 'buy',
              price: outcome.bestAsk,
              quantity: 1,
            },
          ],
          timestamp: new Date(),
        });
      }

      // Strong downward momentum - potential reversal or continuation short
      if (momentum < -this.momentumThreshold && currentPrice > 0.15) {
        // Could signal oversold condition or continued decline
        // More risky, so we apply stricter filters
        if (Math.abs(momentum) > this.momentumThreshold * 2) {
          opportunities.push({
            type: 'binary_spread',
            market,
            description: `Momentum DOWN on ${outcome.outcome}: ${(momentum * 100).toFixed(1)}% - potential reversal`,
            expectedProfit: Math.abs(momentum) * 0.3,
            profitPercentage: Math.abs(momentum) * 30,
            tokens: [
              {
                tokenId: outcome.tokenId,
                outcome: outcome.outcome,
                action: 'buy', // Contrarian play
                price: outcome.bestAsk,
                quantity: 1,
              },
            ],
            timestamp: new Date(),
          });
        }
      }
    }

    return opportunities;
  }

  clearHistory(): void {
    this.priceHistory.clear();
    logger.info('Momentum strategy: Price history cleared');
  }
}
