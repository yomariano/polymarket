import { NormalizedMarket, MarketMatch, CrossPlatformOpportunity, Platform } from '../types/platforms';
import { MarketMatcher } from './market-matcher';
import { KalshiClient } from '../api/platforms/kalshi';
import { PredictItClient } from '../api/platforms/predictit';
import { PolymarketNormalizedClient } from '../api/platforms/polymarket-normalized';
import { logger } from '../utils/logger';

interface CrossPlatformConfig {
  minPriceDiscrepancy: number;  // Minimum price difference to flag
  minConfidence: number;        // Minimum match confidence
  platforms: Platform[];        // Which platforms to scan
}

const DEFAULT_CONFIG: CrossPlatformConfig = {
  minPriceDiscrepancy: 0.03,    // 3 cents / 3%
  minConfidence: 0.6,
  platforms: ['polymarket', 'kalshi', 'predictit'],
};

export class CrossPlatformArbitrage {
  private config: CrossPlatformConfig;
  private matcher: MarketMatcher;
  private clients: Map<Platform, any> = new Map();

  constructor(config: Partial<CrossPlatformConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.matcher = new MarketMatcher({ minConfidence: this.config.minConfidence });

    // Initialize clients for enabled platforms
    if (this.config.platforms.includes('polymarket')) {
      this.clients.set('polymarket', new PolymarketNormalizedClient());
    }
    if (this.config.platforms.includes('kalshi')) {
      this.clients.set('kalshi', new KalshiClient());
    }
    if (this.config.platforms.includes('predictit')) {
      this.clients.set('predictit', new PredictItClient());
    }
  }

  /**
   * Fetch markets from all enabled platforms
   */
  async fetchAllMarkets(): Promise<Map<Platform, NormalizedMarket[]>> {
    const markets = new Map<Platform, NormalizedMarket[]>();

    const fetchPromises = Array.from(this.clients.entries()).map(async ([platform, client]) => {
      try {
        logger.info(`Fetching markets from ${platform}...`);
        const platformMarkets = await client.getMarkets();
        markets.set(platform, platformMarkets);
        logger.info(`  ${platform}: ${platformMarkets.length} markets`);
      } catch (error: any) {
        logger.error(`Failed to fetch ${platform} markets:`, error.message);
        markets.set(platform, []);
      }
    });

    await Promise.all(fetchPromises);
    return markets;
  }

  /**
   * Find cross-platform arbitrage opportunities
   */
  async findOpportunities(): Promise<CrossPlatformOpportunity[]> {
    const opportunities: CrossPlatformOpportunity[] = [];

    // Fetch markets from all platforms
    const allMarkets = await this.fetchAllMarkets();
    const platforms = Array.from(allMarkets.keys());

    // Compare each pair of platforms
    for (let i = 0; i < platforms.length; i++) {
      for (let j = i + 1; j < platforms.length; j++) {
        const platform1 = platforms[i];
        const platform2 = platforms[j];
        const markets1 = allMarkets.get(platform1) || [];
        const markets2 = allMarkets.get(platform2) || [];

        logger.info(`Comparing ${platform1} (${markets1.length}) vs ${platform2} (${markets2.length})...`);

        // Find matching markets
        const matches = this.matcher.findMatches(markets1, markets2);
        logger.info(`  Found ${matches.length} potential matches`);

        // Analyze each match for arbitrage
        for (const match of matches) {
          const opps = this.analyzeMatch(match);
          opportunities.push(...opps);
        }
      }
    }

    // Sort by profit potential
    opportunities.sort((a, b) => b.potentialProfit - a.potentialProfit);

    return opportunities;
  }

  /**
   * Analyze a market match for arbitrage opportunities
   */
  private analyzeMatch(match: MarketMatch): CrossPlatformOpportunity[] {
    const opportunities: CrossPlatformOpportunity[] = [];
    const { market1, market2 } = match;

    // For binary markets, compare YES prices
    if (market1.outcomes.length > 0 && market2.outcomes.length > 0) {
      const outcome1 = market1.outcomes[0];
      const outcome2 = market2.outcomes[0];

      // Get comparable prices
      const price1 = outcome1.lastPrice || outcome1.yesAsk;
      const price2 = outcome2.lastPrice || outcome2.yesAsk;

      const priceDiff = Math.abs(price1 - price2);
      const avgPrice = (price1 + price2) / 2;
      const priceDiffPct = avgPrice > 0 ? (priceDiff / avgPrice) * 100 : 0;

      // Check if price difference exceeds threshold
      if (priceDiff >= this.config.minPriceDiscrepancy) {
        // Determine arbitrage direction
        const [cheapMarket, expensiveMarket] = price1 < price2
          ? [market1, market2]
          : [market2, market1];

        const [cheapOutcome, expensiveOutcome] = price1 < price2
          ? [outcome1, outcome2]
          : [outcome2, outcome1];

        const cheapPrice = Math.min(price1, price2);
        const expensivePrice = Math.max(price1, price2);

        // Pure arbitrage: Buy YES cheap, Buy NO expensive (if prices allow)
        const buyYesCheap = cheapOutcome.yesAsk;
        const buyNoExpensive = expensiveOutcome.noAsk;

        if (buyYesCheap + buyNoExpensive < 1) {
          const profit = 1 - (buyYesCheap + buyNoExpensive);
          opportunities.push({
            market1: cheapMarket,
            market2: expensiveMarket,
            outcome1: cheapOutcome,
            outcome2: expensiveOutcome,
            type: 'arbitrage',
            description: `Buy YES on ${cheapMarket.platform} @ ${buyYesCheap.toFixed(3)}, Buy NO on ${expensiveMarket.platform} @ ${buyNoExpensive.toFixed(3)}`,
            priceDiff,
            priceDiffPct,
            potentialProfit: profit,
            profitPct: (profit / (buyYesCheap + buyNoExpensive)) * 100,
            confidence: match.confidence,
            timestamp: new Date(),
          });
        }

        // Price discrepancy opportunity (not pure arbitrage but tradeable)
        opportunities.push({
          market1: cheapMarket,
          market2: expensiveMarket,
          outcome1: cheapOutcome,
          outcome2: expensiveOutcome,
          type: 'price_discrepancy',
          description: `${cheapMarket.platform} YES @ ${cheapPrice.toFixed(3)} vs ${expensiveMarket.platform} YES @ ${expensivePrice.toFixed(3)}`,
          priceDiff,
          priceDiffPct,
          potentialProfit: priceDiff,
          profitPct: priceDiffPct,
          confidence: match.confidence,
          timestamp: new Date(),
        });
      }
    }

    return opportunities;
  }

  /**
   * Log opportunity details
   */
  logOpportunity(opp: CrossPlatformOpportunity): void {
    const typeEmoji = opp.type === 'arbitrage' ? '🎯' : '📊';
    console.log('');
    console.log(`${typeEmoji} ${opp.type.toUpperCase()} OPPORTUNITY`);
    console.log('='.repeat(60));
    console.log(`Market 1: [${opp.market1.platform}] ${opp.market1.question.substring(0, 50)}...`);
    console.log(`Market 2: [${opp.market2.platform}] ${opp.market2.question.substring(0, 50)}...`);
    console.log(`Match Confidence: ${(opp.confidence * 100).toFixed(1)}%`);
    console.log(`Price Difference: ${(opp.priceDiffPct).toFixed(2)}%`);
    console.log(`Potential Profit: $${opp.potentialProfit.toFixed(4)} (${opp.profitPct.toFixed(2)}%)`);
    console.log(`Strategy: ${opp.description}`);
    console.log('='.repeat(60));
  }
}
