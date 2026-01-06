import { EventEmitter } from 'events';
import { BaseStrategy, StrategyResult } from './base';
import { BinaryArbitrageStrategy } from './binary-arbitrage';
import { MultiOutcomeStrategy } from './multi-outcome';
import { SpreadCaptureStrategy } from './spread-capture';
import { MomentumStrategy } from './momentum';
import { Market, MarketPrices, ArbitrageOpportunity } from '../types';
import { PolymarketClient } from '../api/polymarket';
import { PolymarketWebSocket, PriceUpdate, OrderBookUpdate } from '../api/websocket';
import { parallelExecute, parallelRun, RateLimiter, chunk } from '../utils/parallel';
import { CircuitBreakerRegistry, HealthMonitor } from '../utils/circuit-breaker';
import { logger } from '../utils/logger';
import { config } from '../config';

export interface OrchestratorConfig {
  enableWebSocket: boolean;
  parallelMarketScans: number;
  strategyParallelism: boolean;
  rateLimit: number; // requests per second
  cacheLifetimeMs: number;
}

const DEFAULT_ORCHESTRATOR_CONFIG: OrchestratorConfig = {
  enableWebSocket: true,
  parallelMarketScans: 10,
  strategyParallelism: true,
  rateLimit: 20,
  cacheLifetimeMs: 30000,
};

export class StrategyOrchestrator extends EventEmitter {
  private strategies: BaseStrategy[] = [];
  private client: PolymarketClient;
  private websocket: PolymarketWebSocket | null = null;
  private config: OrchestratorConfig;
  private circuitBreakers: CircuitBreakerRegistry;
  private healthMonitor: HealthMonitor;
  private rateLimiter: RateLimiter;

  // Caches
  private marketsCache: Market[] = [];
  private pricesCache: Map<string, { prices: MarketPrices; timestamp: number }> = new Map();
  private lastMarketRefresh: number = 0;

  // Real-time state
  private realtimePrices: Map<string, PriceUpdate> = new Map();
  private isRunning: boolean = false;

  constructor(client: PolymarketClient, orchestratorConfig: Partial<OrchestratorConfig> = {}) {
    super();
    this.client = client;
    this.config = { ...DEFAULT_ORCHESTRATOR_CONFIG, ...orchestratorConfig };
    this.circuitBreakers = new CircuitBreakerRegistry();
    this.healthMonitor = new HealthMonitor();
    this.rateLimiter = new RateLimiter(this.config.rateLimit, this.config.rateLimit);

    // Initialize default strategies
    this.registerStrategy(new BinaryArbitrageStrategy());
    this.registerStrategy(new MultiOutcomeStrategy());
    this.registerStrategy(new SpreadCaptureStrategy());
    this.registerStrategy(new MomentumStrategy());
  }

  registerStrategy(strategy: BaseStrategy): void {
    this.strategies.push(strategy);
    this.strategies.sort((a, b) => b.getPriority() - a.getPriority());
    logger.info(`Registered strategy: ${strategy.getName()} (priority: ${strategy.getPriority()})`);
  }

  removeStrategy(name: string): void {
    this.strategies = this.strategies.filter(s => s.getName() !== name);
    logger.info(`Removed strategy: ${name}`);
  }

  getStrategies(): BaseStrategy[] {
    return [...this.strategies];
  }

  async initialize(): Promise<void> {
    logger.info('Initializing Strategy Orchestrator...');

    // Load initial markets
    await this.refreshMarkets();

    // Setup WebSocket if enabled
    if (this.config.enableWebSocket) {
      await this.setupWebSocket();
    }

    logger.info(`Orchestrator initialized with ${this.strategies.length} strategies`);
  }

  private async setupWebSocket(): Promise<void> {
    try {
      this.websocket = new PolymarketWebSocket();

      this.websocket.on('price', (update: PriceUpdate) => {
        this.realtimePrices.set(update.tokenId, update);
        this.emit('price_update', update);
      });

      this.websocket.on('orderbook', (update: OrderBookUpdate) => {
        this.emit('orderbook_update', update);
      });

      this.websocket.on('error', (error) => {
        logger.error('WebSocket error:', error);
      });

      this.websocket.on('disconnected', () => {
        logger.warn('WebSocket disconnected');
      });

      await this.websocket.connect();

      // Subscribe to all market tokens
      const tokenIds = this.marketsCache.flatMap(m => m.tokens.map(t => t.token_id));
      this.websocket.subscribeToMarkets(tokenIds);

      logger.info(`WebSocket connected, subscribed to ${tokenIds.length} tokens`);
    } catch (error) {
      logger.warn('WebSocket setup failed, falling back to polling:', error);
      this.config.enableWebSocket = false;
    }
  }

  async refreshMarkets(): Promise<void> {
    const now = Date.now();
    if (now - this.lastMarketRefresh < this.config.cacheLifetimeMs) {
      return;
    }

    try {
      const breaker = this.circuitBreakers.get('markets');
      this.marketsCache = await breaker.execute(() => this.client.getActiveMarkets());
      this.lastMarketRefresh = now;
      logger.info(`Refreshed markets cache: ${this.marketsCache.length} markets`);
    } catch (error) {
      logger.error('Failed to refresh markets:', error);
    }
  }

  private async getPricesWithCache(market: Market): Promise<MarketPrices> {
    const cached = this.pricesCache.get(market.id);
    if (cached && Date.now() - cached.timestamp < this.config.cacheLifetimeMs / 2) {
      return cached.prices;
    }

    await this.rateLimiter.acquire();

    const startTime = Date.now();
    try {
      const breaker = this.circuitBreakers.get('prices');
      const prices = await breaker.execute(() => this.client.getMarketPrices(market));

      this.pricesCache.set(market.id, { prices, timestamp: Date.now() });
      this.healthMonitor.recordSuccess(Date.now() - startTime);

      return prices;
    } catch (error) {
      this.healthMonitor.recordFailure(Date.now() - startTime);
      throw error;
    }
  }

  async runAllStrategies(): Promise<{
    results: StrategyResult[];
    allOpportunities: ArbitrageOpportunity[];
    totalTimeMs: number;
  }> {
    const startTime = Date.now();
    await this.refreshMarkets();

    const enabledStrategies = this.strategies.filter(s => s.isEnabled());

    if (enabledStrategies.length === 0) {
      logger.warn('No strategies enabled');
      return { results: [], allOpportunities: [], totalTimeMs: 0 };
    }

    let results: StrategyResult[];

    if (this.config.strategyParallelism) {
      // Run all strategies in parallel
      results = await this.runStrategiesParallel(enabledStrategies);
    } else {
      // Run strategies sequentially by priority
      results = await this.runStrategiesSequential(enabledStrategies);
    }

    // Aggregate all opportunities
    const allOpportunities = results
      .flatMap(r => r.opportunities)
      .sort((a, b) => b.expectedProfit - a.expectedProfit);

    // Deduplicate opportunities (same market, same type)
    const seen = new Set<string>();
    const uniqueOpportunities = allOpportunities.filter(opp => {
      const key = `${opp.market.id}-${opp.type}-${opp.tokens.map(t => t.tokenId).join(',')}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const totalTimeMs = Date.now() - startTime;

    // Log summary
    logger.info('Strategy run complete:', {
      strategies: results.length,
      marketsScanned: results.reduce((sum, r) => sum + r.marketsScanned, 0),
      opportunitiesFound: uniqueOpportunities.length,
      totalTimeMs,
    });

    return { results, allOpportunities: uniqueOpportunities, totalTimeMs };
  }

  private async runStrategiesParallel(strategies: BaseStrategy[]): Promise<StrategyResult[]> {
    // First, fetch all prices in parallel with rate limiting
    const pricesMap = new Map<string, MarketPrices>();

    const priceResults = await parallelExecute(
      this.marketsCache,
      async (market) => {
        const prices = await this.getPricesWithCache(market);
        return { marketId: market.id, prices };
      },
      { maxConcurrency: this.config.parallelMarketScans, timeoutMs: 5000 }
    );

    priceResults.forEach(result => {
      if (result.success && result.data) {
        pricesMap.set(result.data.marketId, result.data.prices);
      }
    });

    // Now run all strategies in parallel using cached prices
    const strategyTasks = strategies.reduce((acc, strategy) => {
      acc[strategy.getName()] = async () => {
        return strategy.run(
          this.marketsCache,
          async (market) => {
            const cached = pricesMap.get(market.id);
            if (cached) return cached;
            return this.getPricesWithCache(market);
          }
        );
      };
      return acc;
    }, {} as Record<string, () => Promise<StrategyResult>>);

    const taskResults = await parallelRun(strategyTasks, { timeoutMs: 30000 });

    return Object.values(taskResults)
      .filter(r => r.success && r.data)
      .map(r => r.data as StrategyResult);
  }

  private async runStrategiesSequential(strategies: BaseStrategy[]): Promise<StrategyResult[]> {
    const results: StrategyResult[] = [];

    for (const strategy of strategies) {
      try {
        const result = await strategy.run(
          this.marketsCache,
          (market) => this.getPricesWithCache(market)
        );
        results.push(result);
      } catch (error) {
        logger.error(`Strategy ${strategy.getName()} failed:`, error);
        results.push({
          strategyName: strategy.getName(),
          opportunities: [],
          marketsScanned: 0,
          scanTimeMs: 0,
          errors: [(error as Error).message],
        });
      }
    }

    return results;
  }

  async runContinuous(intervalMs: number = config.scanIntervalMs): Promise<void> {
    this.isRunning = true;
    let scanCount = 0;

    logger.info('Starting continuous strategy execution...');

    while (this.isRunning) {
      scanCount++;
      logger.info(`=== Scan #${scanCount} ===`);

      try {
        const { allOpportunities, totalTimeMs } = await this.runAllStrategies();

        if (allOpportunities.length > 0) {
          this.emit('opportunities', allOpportunities);

          // Log top opportunities
          const top3 = allOpportunities.slice(0, 3);
          top3.forEach((opp, i) => {
            logger.opportunity(
              `#${i + 1} [${opp.type}] ${opp.market.question}\n${opp.description}`,
              opp.expectedProfit,
              opp.profitPercentage
            );
          });
        }

        // Log health metrics every 10 scans
        if (scanCount % 10 === 0) {
          const metrics = this.healthMonitor.getMetrics();
          logger.info('Health metrics:', {
            successRate: `${(metrics.successRate * 100).toFixed(1)}%`,
            avgResponseTime: `${metrics.avgResponseTime.toFixed(0)}ms`,
            totalRequests: metrics.totalRequests,
          });
          logger.info('Circuit breakers:', this.circuitBreakers.getStatus());
        }

        // Adjust wait time based on scan duration
        const waitTime = Math.max(100, intervalMs - totalTimeMs);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      } catch (error) {
        logger.error('Error in continuous execution:', error);
        await new Promise(resolve => setTimeout(resolve, intervalMs));
      }
    }
  }

  stop(): void {
    this.isRunning = false;
    if (this.websocket) {
      this.websocket.disconnect();
    }
    logger.info('Orchestrator stopped');
  }

  getHealthMetrics() {
    return this.healthMonitor.getMetrics();
  }

  getCircuitBreakerStatus() {
    return this.circuitBreakers.getStatus();
  }
}
