import { Market, MarketPrices, ArbitrageOpportunity } from '../types';
import { logger } from '../utils/logger';

export interface StrategyConfig {
  name: string;
  enabled: boolean;
  minProfitThreshold: number;
  maxPositionSize: number;
  priority: number; // Higher = executed first
}

export interface StrategyResult {
  strategyName: string;
  opportunities: ArbitrageOpportunity[];
  marketsScanned: number;
  scanTimeMs: number;
  errors: string[];
}

export abstract class BaseStrategy {
  protected config: StrategyConfig;

  constructor(config: Partial<StrategyConfig> & { name: string }) {
    this.config = {
      enabled: true,
      minProfitThreshold: 0.01,
      maxPositionSize: 100,
      priority: 0,
      ...config,
    };
  }

  abstract analyze(market: Market, prices: MarketPrices): ArbitrageOpportunity[];

  async run(markets: Market[], getPrices: (m: Market) => Promise<MarketPrices>): Promise<StrategyResult> {
    const startTime = Date.now();
    const opportunities: ArbitrageOpportunity[] = [];
    const errors: string[] = [];

    if (!this.config.enabled) {
      return {
        strategyName: this.config.name,
        opportunities: [],
        marketsScanned: 0,
        scanTimeMs: 0,
        errors: ['Strategy disabled'],
      };
    }

    for (const market of markets) {
      try {
        const prices = await getPrices(market);
        const marketOpps = this.analyze(market, prices);

        // Filter by profit threshold
        const viableOpps = marketOpps.filter(
          opp => opp.expectedProfit >= this.config.minProfitThreshold
        );

        opportunities.push(...viableOpps);
      } catch (error) {
        errors.push(`Market ${market.id}: ${(error as Error).message}`);
      }
    }

    return {
      strategyName: this.config.name,
      opportunities,
      marketsScanned: markets.length,
      scanTimeMs: Date.now() - startTime,
      errors,
    };
  }

  getName(): string {
    return this.config.name;
  }

  getPriority(): number {
    return this.config.priority;
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  enable(): void {
    this.config.enabled = true;
    logger.info(`Strategy ${this.config.name} enabled`);
  }

  disable(): void {
    this.config.enabled = false;
    logger.info(`Strategy ${this.config.name} disabled`);
  }
}
