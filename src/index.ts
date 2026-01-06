import { PolymarketClient } from './api/polymarket';
import { Trader } from './api/trader';
import { StrategyOrchestrator } from './strategies/orchestrator';
import { config, validateConfig } from './config';
import { logger } from './utils/logger';
import { LatencyMonitor, findOptimalRegion } from './utils/latency';
import { TimingAnalyzer } from './strategies/timing';
import { ArbitrageOpportunity } from './types';

class ArbitrageBot {
  private client: PolymarketClient;
  private trader: Trader;
  private orchestrator: StrategyOrchestrator;
  private latencyMonitor: LatencyMonitor;
  private timingAnalyzer: TimingAnalyzer;
  private isRunning: boolean = false;

  constructor() {
    this.client = new PolymarketClient();
    this.trader = new Trader();
    this.orchestrator = new StrategyOrchestrator(this.client, {
      enableWebSocket: process.env.ENABLE_WEBSOCKET !== 'false',
      parallelMarketScans: parseInt(process.env.PARALLEL_SCANS || '10', 10),
      strategyParallelism: true,
      rateLimit: parseInt(process.env.RATE_LIMIT || '20', 10),
    });
    this.latencyMonitor = new LatencyMonitor();
    this.timingAnalyzer = new TimingAnalyzer();
  }

  async initialize(): Promise<void> {
    logger.info('='.repeat(60));
    logger.info('Polymarket Arbitrage Bot - Parallel Edition');
    logger.info('='.repeat(60));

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
      try {
        const metric = await this.latencyMonitor.measureLatency();
        logger.debug(`Latency sample ${i + 1}: ${metric.total}ms`);
      } catch (error) {
        logger.warn(`Latency measurement ${i + 1} failed`);
      }
    }
    this.latencyMonitor.logStats();

    // Optional: Find optimal AWS region
    if (process.env.CHECK_REGIONS === 'true') {
      await findOptimalRegion();
    }

    // Initialize orchestrator (loads markets, connects WebSocket)
    await this.orchestrator.initialize();

    // Setup opportunity handler
    this.orchestrator.on('opportunities', (opportunities: ArbitrageOpportunity[]) => {
      this.handleOpportunities(opportunities);
    });

    if (config.dryRun) {
      logger.warn('Running in DRY RUN mode - no real trades will be executed');
    }

    // Log active strategies
    const strategies = this.orchestrator.getStrategies();
    logger.info('Active strategies:');
    strategies.forEach(s => {
      logger.info(`  - ${s.getName()} (priority: ${s.getPriority()}, enabled: ${s.isEnabled()})`);
    });
  }

  private async handleOpportunities(opportunities: ArbitrageOpportunity[]): Promise<void> {
    const currentLatency = this.latencyMonitor.getAverageLatency();

    for (const opp of opportunities) {
      const priceAge = Date.now() - opp.timestamp.getTime();
      const decision = this.timingAnalyzer.shouldAttemptTrade(
        priceAge,
        opp.expectedProfit,
        currentLatency
      );

      if (!decision.attempt) {
        logger.debug(`Skipping opportunity: ${decision.reason}`);
        continue;
      }

      // Calculate position size
      const positionMultiplier = this.timingAnalyzer.getPositionSizeMultiplier(priceAge, currentLatency);
      const positionSize = Math.floor(config.maxPositionSize * positionMultiplier);

      if (positionSize > 0) {
        logger.info(`Executing: ${opp.description}`);
        logger.info(`Position size: ${positionSize} (${(positionMultiplier * 100).toFixed(0)}% of max)`);

        try {
          await this.trader.executeArbitrage(opp, positionSize);
        } catch (error) {
          logger.error('Trade execution failed:', error);
        }
      }
    }
  }

  async start(): Promise<void> {
    await this.initialize();
    this.isRunning = true;

    logger.info('');
    logger.info('Bot started. Press Ctrl+C to stop.');
    logger.info('');

    // Run orchestrator in continuous mode
    await this.orchestrator.runContinuous(config.scanIntervalMs);
  }

  stop(): void {
    logger.info('Stopping bot...');
    this.isRunning = false;
    this.orchestrator.stop();
  }
}

// Single scan mode for testing
async function runSingleScan(): Promise<void> {
  logger.info('Running single scan...');

  const client = new PolymarketClient();
  const orchestrator = new StrategyOrchestrator(client, {
    enableWebSocket: false,
    parallelMarketScans: 5,
  });

  await orchestrator.initialize();
  const { results, allOpportunities, totalTimeMs } = await orchestrator.runAllStrategies();

  logger.info('');
  logger.info('=== Scan Results ===');
  logger.info(`Total time: ${totalTimeMs}ms`);
  logger.info(`Opportunities found: ${allOpportunities.length}`);
  logger.info('');

  results.forEach(result => {
    logger.info(`Strategy: ${result.strategyName}`);
    logger.info(`  Markets scanned: ${result.marketsScanned}`);
    logger.info(`  Scan time: ${result.scanTimeMs}ms`);
    logger.info(`  Opportunities: ${result.opportunities.length}`);
    if (result.errors.length > 0) {
      logger.info(`  Errors: ${result.errors.length}`);
    }
  });

  if (allOpportunities.length > 0) {
    logger.info('');
    logger.info('=== Top Opportunities ===');
    allOpportunities.slice(0, 5).forEach((opp, i) => {
      logger.info(`${i + 1}. [${opp.type}] ${opp.market.question}`);
      logger.info(`   ${opp.description}`);
      logger.info(`   Profit: $${opp.expectedProfit.toFixed(4)} (${opp.profitPercentage.toFixed(2)}%)`);
    });
  }

  orchestrator.stop();
}

// Main entry point
async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes('--single') || args.includes('-s')) {
    await runSingleScan();
    return;
  }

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
