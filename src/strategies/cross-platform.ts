import { NormalizedMarket, MarketMatch, CrossPlatformOpportunity, Platform } from '../types/platforms';
import { MarketMatcher } from './market-matcher';
import { KalshiClient } from '../api/platforms/kalshi';
import { MyriadClient } from '../api/platforms/myriad';
import { PolymarketNormalizedClient } from '../api/platforms/polymarket-normalized';
import { logger } from '../utils/logger';

interface CrossPlatformConfig {
  minPriceDiscrepancy: number;  // Minimum price difference to flag
  minConfidence: number;        // Minimum match confidence
  platforms: Platform[];        // Which platforms to scan
}

const DEFAULT_CONFIG: CrossPlatformConfig = {
  minPriceDiscrepancy: 0.05,    // 5 cents / 5%
  minConfidence: 0.7,           // Higher confidence threshold
  platforms: ['polymarket', 'kalshi', 'myriad'],
};

/**
 * Platform fee structures (as of Jan 2026)
 *
 * Polymarket: ~0% for most markets (0.01% on US regulated)
 * Kalshi: 0.07 × P × (1-P) where P is price (max ~1.75% at P=0.50)
 * Myriad: ~3% on buys/sells + 1% dev fee
 */
const PLATFORM_FEES: Record<Platform, number> = {
  // Polymarket: ~0% for most markets, 0.1% conservative estimate
  polymarket: 0.001,
  // Kalshi: Uses variable fee, we use average ~1% estimate
  // Actual formula: 0.07 × P × (1-P), max 1.75% at P=0.50
  kalshi: 0.01,
  // Myriad: ~3% trading + 1% dev = 4%
  myriad: 0.04,
};

// Kalshi variable fee multiplier for precise calculation
const KALSHI_FEE_MULTIPLIER = 0.07;

/**
 * Calculate trading fee for a platform at a given price
 */
function calculateFee(platform: Platform, price: number): number {
  if (platform === 'kalshi') {
    // Kalshi uses variable fee: 0.07 × P × (1-P)
    // Max at P=0.50: 0.07 × 0.5 × 0.5 = 0.0175 (1.75%)
    return KALSHI_FEE_MULTIPLIER * price * (1 - price);
  }

  // For polymarket and myriad, use flat fee
  return PLATFORM_FEES[platform] || 0.02;
}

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
    if (this.config.platforms.includes('myriad')) {
      this.clients.set('myriad', new MyriadClient());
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

    // Deduplicate based on question text similarity (not just IDs)
    const deduped = this.deduplicateOpportunities(opportunities);

    // Sort by profit potential
    deduped.sort((a, b) => b.potentialProfit - a.potentialProfit);

    return deduped;
  }

  /**
   * Deduplicate opportunities based on question text similarity and price
   */
  private deduplicateOpportunities(opportunities: CrossPlatformOpportunity[]): CrossPlatformOpportunity[] {
    const seen = new Set<string>();
    return opportunities.filter(opp => {
      // Create a key based on normalized question, platforms, type, and rounded price
      // Use only the first question (the one we'd buy from) to group similar matches
      const q1 = opp.market1.question.toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 40);
      const platforms = [opp.market1.platform, opp.market2.platform].sort().join('-');
      const priceKey = Math.round(opp.priceDiffPct * 10); // Round to 0.1% precision
      const key = `${platforms}|${q1}|${opp.type}|${priceKey}`;

      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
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
          const grossProfit = 1 - (buyYesCheap + buyNoExpensive);

          // Calculate fees for each platform
          const fee1 = calculateFee(cheapMarket.platform, buyYesCheap);
          const fee2 = calculateFee(expensiveMarket.platform, buyNoExpensive);
          const totalFees = fee1 + fee2;

          // Net profit after fees
          const netProfit = grossProfit - totalFees;

          // Only report if still profitable after fees
          if (netProfit > 0) {
            opportunities.push({
              market1: cheapMarket,
              market2: expensiveMarket,
              outcome1: cheapOutcome,
              outcome2: expensiveOutcome,
              type: 'arbitrage',
              description: `Buy YES on ${cheapMarket.platform} @ ${buyYesCheap.toFixed(3)}, Buy NO on ${expensiveMarket.platform} @ ${buyNoExpensive.toFixed(3)} (fees: ${(totalFees * 100).toFixed(2)}%)`,
              priceDiff,
              priceDiffPct,
              potentialProfit: netProfit,
              profitPct: (netProfit / (buyYesCheap + buyNoExpensive)) * 100,
              confidence: match.confidence,
              timestamp: new Date(),
            });
          }
        }

        // Price discrepancy opportunity (not pure arbitrage but tradeable)
        // Calculate fees if you were to trade on both platforms
        const discFee1 = calculateFee(cheapMarket.platform, cheapPrice);
        const discFee2 = calculateFee(expensiveMarket.platform, expensivePrice);
        const discTotalFees = discFee1 + discFee2;
        const netPriceDiff = priceDiff - discTotalFees;

        opportunities.push({
          market1: cheapMarket,
          market2: expensiveMarket,
          outcome1: cheapOutcome,
          outcome2: expensiveOutcome,
          type: 'price_discrepancy',
          description: `${cheapMarket.platform} YES @ ${cheapPrice.toFixed(3)} vs ${expensiveMarket.platform} YES @ ${expensivePrice.toFixed(3)} (fees: ${(discTotalFees * 100).toFixed(2)}%)`,
          priceDiff,
          priceDiffPct,
          potentialProfit: Math.max(0, netPriceDiff), // Net profit after fees
          profitPct: netPriceDiff > 0 ? (netPriceDiff / cheapPrice) * 100 : 0,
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
