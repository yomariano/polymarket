import axios, { AxiosInstance } from 'axios';
import { Platform, NormalizedMarket, NormalizedOutcome, PlatformClient } from '../../types/platforms';
import { logger } from '../../utils/logger';

interface KalshiMarket {
  ticker: string;
  event_ticker: string;
  market_type: string;
  title?: string;
  subtitle?: string;
  yes_bid: number;
  yes_ask: number;
  no_bid: number;
  no_ask: number;
  last_price: number;
  volume: number;
  liquidity: number;
  open_interest: number;
  close_time: string;
  expiration_time: string;
  status: string;
  result: string;
  category?: string;
}

interface KalshiEvent {
  event_ticker: string;
  title: string;
  category: string;
  markets: KalshiMarket[];
}

export class KalshiClient implements PlatformClient {
  name: Platform = 'kalshi';
  private client: AxiosInstance;
  private baseUrl = 'https://api.elections.kalshi.com/trade-api/v2';

  constructor() {
    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 15000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  async getMarkets(): Promise<NormalizedMarket[]> {
    const markets: NormalizedMarket[] = [];

    try {
      // Get open markets
      const response = await this.client.get('/markets', {
        params: {
          limit: 200,
          status: 'open',
        },
      });

      const kalshiMarkets: KalshiMarket[] = response.data.markets || [];

      for (const km of kalshiMarkets) {
        if (km.market_type !== 'binary') continue;

        const normalized = this.normalizeMarket(km);
        if (normalized) {
          markets.push(normalized);
        }
      }

      logger.debug(`Kalshi: Fetched ${markets.length} markets`);
    } catch (error: any) {
      logger.error('Kalshi API error:', error.message);
    }

    return markets;
  }

  async getMarket(id: string): Promise<NormalizedMarket | null> {
    try {
      const response = await this.client.get(`/markets/${id}`);
      return this.normalizeMarket(response.data.market);
    } catch (error) {
      return null;
    }
  }

  async getEvents(): Promise<KalshiEvent[]> {
    try {
      const response = await this.client.get('/events', {
        params: { limit: 100, status: 'open' },
      });
      return response.data.events || [];
    } catch (error: any) {
      logger.error('Kalshi events API error:', error.message);
      return [];
    }
  }

  private normalizeMarket(km: KalshiMarket): NormalizedMarket | null {
    if (!km) return null;

    // Kalshi prices are in cents (0-100)
    const yesAsk = km.yes_ask / 100;
    const yesBid = km.yes_bid / 100;
    const noAsk = km.no_ask / 100;
    const noBid = km.no_bid / 100;
    const lastPrice = km.last_price / 100;

    const outcome: NormalizedOutcome = {
      id: km.ticker,
      name: km.subtitle || 'Yes',
      yesAsk,
      yesBid,
      noAsk,
      noBid,
      lastPrice,
    };

    return {
      platform: 'kalshi',
      id: km.ticker,
      question: km.title || km.event_ticker,
      category: km.category || this.extractCategory(km.event_ticker),
      outcomes: [outcome],
      endDate: km.expiration_time ? new Date(km.expiration_time) : null,
      volume: km.volume || 0,
      liquidity: (km.liquidity || 0) / 100, // Convert cents to dollars
      url: `https://kalshi.com/markets/${km.ticker}`,
      rawData: km,
    };
  }

  private extractCategory(ticker: string): string {
    if (ticker.includes('PRES') || ticker.includes('ELECT')) return 'politics';
    if (ticker.includes('NBA') || ticker.includes('NFL') || ticker.includes('MLB')) return 'sports';
    if (ticker.includes('ECON') || ticker.includes('FED') || ticker.includes('CPI')) return 'economics';
    if (ticker.includes('WEATHER') || ticker.includes('TEMP')) return 'weather';
    return 'other';
  }
}
