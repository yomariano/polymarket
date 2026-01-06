import { Market, MarketPrices, ArbitrageOpportunity, TokenOpportunity } from '../types';
import { config } from '../config';

export class ArbitrageDetector {
  /**
   * Detect binary market arbitrage opportunities.
   * In a binary market (YES/NO), the sum of YES + NO prices should equal 1.
   * If YES ask + NO ask < 1, there's a guaranteed profit opportunity.
   */
  detectBinaryArbitrage(marketPrices: MarketPrices): ArbitrageOpportunity | null {
    if (marketPrices.outcomes.length !== 2) {
      return null;
    }

    const [outcome1, outcome2] = marketPrices.outcomes;

    // Strategy 1: Buy both outcomes if total ask < 1
    const totalAskCost = outcome1.bestAsk + outcome2.bestAsk;
    if (totalAskCost < 1) {
      const profit = 1 - totalAskCost;
      const profitPercentage = (profit / totalAskCost) * 100;

      if (profit >= config.minProfitThreshold) {
        return {
          type: 'binary_spread',
          market: {} as Market,
          description: `Buy both outcomes: ${outcome1.outcome} @ ${outcome1.bestAsk} + ${outcome2.outcome} @ ${outcome2.bestAsk} = ${totalAskCost.toFixed(4)}. Guaranteed return: $1`,
          expectedProfit: profit,
          profitPercentage,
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
        };
      }
    }

    // Strategy 2: Sell both outcomes if total bid > 1
    const totalBidValue = outcome1.bestBid + outcome2.bestBid;
    if (totalBidValue > 1) {
      const profit = totalBidValue - 1;
      const profitPercentage = (profit / 1) * 100;

      if (profit >= config.minProfitThreshold) {
        return {
          type: 'binary_spread',
          market: {} as Market,
          description: `Sell both outcomes: ${outcome1.outcome} @ ${outcome1.bestBid} + ${outcome2.outcome} @ ${outcome2.bestBid} = ${totalBidValue.toFixed(4)}. Cost to create: $1`,
          expectedProfit: profit,
          profitPercentage,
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
        };
      }
    }

    return null;
  }

  /**
   * Detect multi-outcome market arbitrage.
   * For markets with 3+ outcomes, all outcomes should sum to 1.
   */
  detectMultiOutcomeArbitrage(marketPrices: MarketPrices): ArbitrageOpportunity | null {
    if (marketPrices.outcomes.length <= 2) {
      return null;
    }

    const outcomes = marketPrices.outcomes;

    // Calculate total cost to buy all outcomes
    const totalAskCost = outcomes.reduce((sum, o) => sum + o.bestAsk, 0);

    if (totalAskCost < 1) {
      const profit = 1 - totalAskCost;
      const profitPercentage = (profit / totalAskCost) * 100;

      if (profit >= config.minProfitThreshold) {
        return {
          type: 'multi_outcome',
          market: {} as Market,
          description: `Buy all ${outcomes.length} outcomes for ${totalAskCost.toFixed(4)}. One will pay $1.`,
          expectedProfit: profit,
          profitPercentage,
          tokens: outcomes.map(o => ({
            tokenId: o.tokenId,
            outcome: o.outcome,
            action: 'buy' as const,
            price: o.bestAsk,
            quantity: 1,
          })),
          timestamp: new Date(),
        };
      }
    }

    return null;
  }

  /**
   * Detect spread opportunities within a single market.
   * When bid-ask spread is significantly negative, it indicates mispricing.
   */
  detectSpreadOpportunity(marketPrices: MarketPrices): ArbitrageOpportunity | null {
    for (const outcome of marketPrices.outcomes) {
      const spread = outcome.bestAsk - outcome.bestBid;
      const spreadPercentage = spread / outcome.midPrice;

      // Large negative spread indicates an opportunity
      if (spread < -config.minProfitThreshold) {
        return {
          type: 'binary_spread',
          market: {} as Market,
          description: `${outcome.outcome}: Buy @ ${outcome.bestAsk}, Sell @ ${outcome.bestBid}. Negative spread: ${spread.toFixed(4)}`,
          expectedProfit: Math.abs(spread),
          profitPercentage: Math.abs(spreadPercentage) * 100,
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
        };
      }
    }

    return null;
  }

  /**
   * Analyze a market for all arbitrage opportunities.
   */
  analyzeMarket(market: Market, marketPrices: MarketPrices): ArbitrageOpportunity[] {
    const opportunities: ArbitrageOpportunity[] = [];

    const binaryArb = this.detectBinaryArbitrage(marketPrices);
    if (binaryArb) {
      binaryArb.market = market;
      opportunities.push(binaryArb);
    }

    const multiArb = this.detectMultiOutcomeArbitrage(marketPrices);
    if (multiArb) {
      multiArb.market = market;
      opportunities.push(multiArb);
    }

    const spreadArb = this.detectSpreadOpportunity(marketPrices);
    if (spreadArb) {
      spreadArb.market = market;
      opportunities.push(spreadArb);
    }

    return opportunities;
  }

  /**
   * Calculate optimal position size based on available liquidity and risk parameters.
   */
  calculatePositionSize(
    opportunity: ArbitrageOpportunity,
    maxSize: number = config.maxPositionSize
  ): number {
    // Start with max allowed position size
    let positionSize = maxSize;

    // Consider profit threshold - need meaningful absolute profit
    const minAbsoluteProfit = 0.50; // $0.50 minimum to cover gas
    const requiredSize = minAbsoluteProfit / opportunity.expectedProfit;
    positionSize = Math.max(positionSize, requiredSize);

    // Cap at max position size
    positionSize = Math.min(positionSize, maxSize);

    return Math.floor(positionSize);
  }
}
