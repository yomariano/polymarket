import { BaseStrategy, StrategyConfig } from './base';
import { Market, MarketPrices, ArbitrageOpportunity } from '../types';

export class SpreadCaptureStrategy extends BaseStrategy {
  private spreadThreshold: number;

  constructor(config: Partial<StrategyConfig> & { spreadThreshold?: number } = {}) {
    super({ name: 'spread-capture', priority: 5, ...config });
    this.spreadThreshold = config.spreadThreshold ?? 0.02; // 2% spread
  }

  analyze(market: Market, prices: MarketPrices): ArbitrageOpportunity[] {
    const opportunities: ArbitrageOpportunity[] = [];

    for (const outcome of prices.outcomes) {
      // Check for negative spread (bid > ask) - immediate arbitrage
      if (outcome.bestBid > outcome.bestAsk && outcome.bestAsk > 0) {
        const profit = outcome.bestBid - outcome.bestAsk;
        opportunities.push({
          type: 'binary_spread',
          market,
          description: `Negative spread on ${outcome.outcome}: Buy @ ${outcome.bestAsk.toFixed(3)}, Sell @ ${outcome.bestBid.toFixed(3)}`,
          expectedProfit: profit,
          profitPercentage: (profit / outcome.bestAsk) * 100,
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

      // Check for wide spreads that might indicate mispricing
      const spread = outcome.bestAsk - outcome.bestBid;
      const spreadPct = spread / outcome.midPrice;

      if (spreadPct > this.spreadThreshold && outcome.midPrice > 0.1 && outcome.midPrice < 0.9) {
        // Wide spread in the middle range - potential market making opportunity
        // Log but don't create opportunity (requires different execution strategy)
      }
    }

    return opportunities;
  }
}
