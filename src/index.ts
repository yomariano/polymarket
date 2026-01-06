import { PolymarketClient } from './api/polymarket';
import { ArbitrageDetector } from './strategies/arbitrage';
import { Trader } from './api/trader';
import { config, validateConfig } from './config';
import { logger } from './utils/logger';
import { LatencyMonitor, findOptimalRegion } from './utils/latency';
import { TimingAnalyzer, getOptimalParallelism } from './strategies/timing';
import { ArbitrageOpportunity, Market } from './types';

class ArbitrageBot {
  private client: PolymarketClient;
  private detector: ArbitrageDetector;
  private trader: Trader;
  private latencyMonitor: LatencyMonitor;
  private timingAnalyzer: TimingAnalyzer;
  private isRunning: boolean = false;
  private marketsCache: Market[] = [];
  private lastCacheUpdate: Date = new Date(0);
  private cacheLifetimeMs: number = 60000; // 1 minute
  private scanCount: number = 0;

  constructor() {
    this.client = new PolymarketClient();
    this.detector = new ArbitrageDetector();
    this.trader = new Trader();
    this.latencyMonitor = new LatencyMonitor();
    this.timingAnalyzer = new TimingAnalyzer();
  }

  async initialize(): Promise<void> {
    logger.info('Initializing Polymarket Arbitrage Bot...');
    validateConfig();

    logger.info('Configuration:', {
      apiUrl: config.apiUrl,
      minProfitThreshold: config.minProfitThreshold,
      maxPositionSize: config.maxPositionSize,
      scanIntervalMs: config.scanIntervalMs,
      dryRun: config.dryRun,
    });

    // Measure initial latency
    logger.info('Measuring connection latency...');
    for (let i = 0; i < 5; i++) {
      const metric = await this.latencyMonitor.measureLatency();
      logger.debug(`Latency sample ${i + 1}: ${metric.total}ms`);
    }
    this.latencyMonitor.logStats();

    // Optional: Find optimal AWS region for hosting
    if (process.env.CHECK_REGIONS === 'true') {
      await findOptimalRegion();
    }

    if (config.dryRun) {
      logger.warn('Running in DRY RUN mode - no real trades will be executed');
    }
  }

  async refreshMarketsCache(): Promise<void> {
    const now = new Date();
    if (now.getTime() - this.lastCacheUpdate.getTime() > this.cacheLifetimeMs) {
      logger.debug('Refreshing markets cache...');
      this.marketsCache = await this.client.getActiveMarkets();
      this.lastCacheUpdate = now;
      logger.info(`Cached ${this.marketsCache.length} active markets`);
    }
  }

  async scanForOpportunities(): Promise<ArbitrageOpportunity[]> {
    const opportunities: ArbitrageOpportunity[] = [];

    await this.refreshMarketsCache();

    for (const market of this.marketsCache) {
      try {
        const prices = await this.client.getMarketPrices(market);
        const marketOpportunities = this.detector.analyzeMarket(market, prices);

        for (const opp of marketOpportunities) {
          logger.opportunity(
            `Market: ${market.question}\n${opp.description}`,
            opp.expectedProfit,
            opp.profitPercentage
          );
          opportunities.push(opp);
        }

        // Rate limiting between market scans
        await this.sleep(50);
      } catch (error) {
        logger.debug(`Error scanning market ${market.id}: ${error}`);
      }
    }

    return opportunities;
  }

  async executeOpportunities(opportunities: ArbitrageOpportunity[]): Promise<void> {
    for (const opp of opportunities) {
      const positionSize = this.detector.calculatePositionSize(opp);

      if (positionSize > 0) {
        logger.info(`Attempting to execute arbitrage with position size: ${positionSize}`);
        await this.trader.executeArbitrage(opp, positionSize);
      }
    }
  }

  async runOnce(): Promise<void> {
    this.scanCount++;
    logger.info(`Scan #${this.scanCount} - Scanning for arbitrage opportunities...`);
    const startTime = Date.now();

    // Measure latency each scan
    await this.latencyMonitor.measureLatency();
    const currentLatency = this.latencyMonitor.getAverageLatency();

    const opportunities = await this.scanForOpportunities();

    // Filter opportunities based on timing analysis
    const viableOpportunities = opportunities.filter(opp => {
      const priceAge = Date.now() - opp.timestamp.getTime();
      const decision = this.timingAnalyzer.shouldAttemptTrade(
        priceAge,
        opp.expectedProfit,
        currentLatency
      );
      if (!decision.attempt) {
        logger.debug(`Skipping opportunity: ${decision.reason}`);
      }
      return decision.attempt;
    });

    const scanTime = Date.now() - startTime;
    logger.info(`Scan completed in ${scanTime}ms. Found ${opportunities.length} opportunities (${viableOpportunities.length} viable).`);

    // Log latency stats every 10 scans
    if (this.scanCount % 10 === 0) {
      this.latencyMonitor.logStats();
    }

    if (viableOpportunities.length > 0) {
      await this.executeOpportunities(viableOpportunities);
    }
  }

  async start(): Promise<void> {
    await this.initialize();
    this.isRunning = true;

    logger.info('Bot started. Press Ctrl+C to stop.');

    while (this.isRunning) {
      try {
        await this.runOnce();
      } catch (error) {
        logger.error('Error in scan cycle', error);
      }

      await this.sleep(config.scanIntervalMs);
    }
  }

  stop(): void {
    logger.info('Stopping bot...');
    this.isRunning = false;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Main entry point
async function main(): Promise<void> {
  const bot = new ArbitrageBot();

  // Handle graceful shutdown
  process.on('SIGINT', () => {
    bot.stop();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    bot.stop();
    process.exit(0);
  });

  await bot.start();
}

main().catch(error => {
  logger.error('Fatal error', error);
  process.exit(1);
});
