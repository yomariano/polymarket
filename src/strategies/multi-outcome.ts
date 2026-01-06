import { BaseStrategy, StrategyConfig } from './base';
import { Market, MarketPrices, ArbitrageOpportunity } from '../types';

export class MultiOutcomeStrategy extends BaseStrategy {
  constructor(config: Partial<StrategyConfig> = {}) {
    super({ name: 'multi-outcome', priority: 8, ...config });
  }

  analyze(market: Market, prices: MarketPrices): ArbitrageOpportunity[] {
    const opportunities: ArbitrageOpportunity[] = [];

    if (prices.outcomes.length <= 2) {
      return opportunities;
    }

    // Calculate total cost to buy all outcomes
    const totalAskCost = prices.outcomes.reduce((sum, o) => sum + o.bestAsk, 0);

    if (totalAskCost < 1 && totalAskCost > 0) {
      const profit = 1 - totalAskCost;
      opportunities.push({
        type: 'multi_outcome',
        market,
        description: `Buy all ${prices.outcomes.length} outcomes for ${totalAskCost.toFixed(4)}`,
        expectedProfit: profit,
        profitPercentage: (profit / totalAskCost) * 100,
        tokens: prices.outcomes.map(o => ({
          tokenId: o.tokenId,
          outcome: o.outcome,
          action: 'buy' as const,
          price: o.bestAsk,
          quantity: 1,
        })),
        timestamp: new Date(),
      });
    }

    // Check for subset arbitrage (any combination of outcomes)
    // This is more computationally expensive but can find hidden opportunities
    if (prices.outcomes.length <= 5) {
      const subsetOpps = this.findSubsetArbitrage(market, prices);
      opportunities.push(...subsetOpps);
    }

    return opportunities;
  }

  private findSubsetArbitrage(market: Market, prices: MarketPrices): ArbitrageOpportunity[] {
    const opportunities: ArbitrageOpportunity[] = [];
    const n = prices.outcomes.length;

    // Check all subsets of size >= 2
    for (let mask = 3; mask < (1 << n); mask++) {
      const subset = prices.outcomes.filter((_, i) => mask & (1 << i));
      if (subset.length < 2) continue;

      const totalAsk = subset.reduce((sum, o) => sum + o.bestAsk, 0);

      // If these outcomes are mutually exclusive and exhaustive within a subset
      // this would need domain knowledge about the market structure
      // For now, we skip this advanced logic
    }

    return opportunities;
  }
}
