import { BaseStrategy, StrategyConfig } from './base';
import { Market, MarketPrices, ArbitrageOpportunity } from '../types';

export class BinaryArbitrageStrategy extends BaseStrategy {
  constructor(config: Partial<StrategyConfig> = {}) {
    super({ name: 'binary-arbitrage', priority: 10, ...config });
  }

  analyze(market: Market, prices: MarketPrices): ArbitrageOpportunity[] {
    const opportunities: ArbitrageOpportunity[] = [];

    if (prices.outcomes.length !== 2) {
      return opportunities;
    }

    const [outcome1, outcome2] = prices.outcomes;

    // Strategy: Buy both outcomes if total cost < $1
    const totalAskCost = outcome1.bestAsk + outcome2.bestAsk;
    if (totalAskCost < 1 && totalAskCost > 0) {
      const profit = 1 - totalAskCost;
      opportunities.push({
        type: 'binary_spread',
        market,
        description: `Buy both: ${outcome1.outcome} @ ${outcome1.bestAsk.toFixed(3)} + ${outcome2.outcome} @ ${outcome2.bestAsk.toFixed(3)} = ${totalAskCost.toFixed(4)}`,
        expectedProfit: profit,
        profitPercentage: (profit / totalAskCost) * 100,
        tokens: [
          {
            tokenId: outcome1.tokenId,
            outcome: outcome1.outcome,
            action: 'buy',
            price: outcome1.bestAsk,
            quantity: 1,
          },
          {
            tokenId: outcome2.tokenId,
            outcome: outcome2.outcome,
            action: 'buy',
            price: outcome2.bestAsk,
            quantity: 1,
          },
        ],
        timestamp: new Date(),
      });
    }

    // Strategy: Sell both outcomes if total value > $1
    const totalBidValue = outcome1.bestBid + outcome2.bestBid;
    if (totalBidValue > 1) {
      const profit = totalBidValue - 1;
      opportunities.push({
        type: 'binary_spread',
        market,
        description: `Sell both: ${outcome1.outcome} @ ${outcome1.bestBid.toFixed(3)} + ${outcome2.outcome} @ ${outcome2.bestBid.toFixed(3)} = ${totalBidValue.toFixed(4)}`,
        expectedProfit: profit,
        profitPercentage: (profit / 1) * 100,
        tokens: [
          {
            tokenId: outcome1.tokenId,
            outcome: outcome1.outcome,
            action: 'sell',
            price: outcome1.bestBid,
            quantity: 1,
          },
          {
            tokenId: outcome2.tokenId,
            outcome: outcome2.outcome,
            action: 'sell',
            price: outcome2.bestBid,
            quantity: 1,
          },
        ],
        timestamp: new Date(),
      });
    }

    return opportunities;
  }
}
