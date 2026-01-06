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
  sub_title?: string;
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
      // Fetch events to get proper questions (markets endpoint returns coded tickers)
      const eventsResponse = await this.client.get('/events', {
        params: {
          limit: 100,  // Limit to avoid too many API calls
          status: 'open',
        },
      });

      const events: KalshiEvent[] = eventsResponse.data.events || [];

      // Filter to only non-sports events for cross-platform comparison
      const relevantEvents = events.filter(e => {
        const cat = e.category?.toLowerCase() || '';
        // Skip sports parlays - these are mostly NBA/NFL props that won't match other platforms
        return !cat.includes('sport') && !e.event_ticker.includes('KXNBA') &&
               !e.event_ticker.includes('KXNFL') && !e.event_ticker.includes('KXMLB');
      });

      logger.debug(`Kalshi: Filtered ${events.length} events to ${relevantEvents.length} non-sports events`);

      // For each event, get markets under it (with rate limiting)
      for (const event of relevantEvents) {
        try {
          const marketsResponse = await this.client.get('/markets', {
            params: {
              event_ticker: event.event_ticker,
              status: 'open',
            },
          });

          const eventMarkets: KalshiMarket[] = marketsResponse.data.markets || [];

          for (const km of eventMarkets) {
            if (km.market_type !== 'binary') continue;

            // Use event title as question, market subtitle as outcome
            const normalized = this.normalizeMarketFromEvent(event, km);
            if (normalized) {
              markets.push(normalized);
            }
          }

          // Small delay to avoid rate limiting
          await new Promise(r => setTimeout(r, 50));
        } catch (err: any) {
          logger.debug(`Failed to fetch markets for event ${event.event_ticker}: ${err.message}`);
        }
      }

      logger.debug(`Kalshi: Fetched ${markets.length} markets from ${events.length} events`);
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

  private normalizeMarketFromEvent(event: KalshiEvent, km: KalshiMarket): NormalizedMarket | null {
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

    // Use event title + sub_title for the question
    const question = event.sub_title
      ? `${event.title} - ${event.sub_title}`
      : event.title;

    return {
      platform: 'kalshi',
      id: km.ticker,
      question,
      category: event.category ? this.mapCategory(event.category) : this.extractCategory(km.event_ticker),
      outcomes: [outcome],
      endDate: km.expiration_time ? new Date(km.expiration_time) : null,
      volume: km.volume || 0,
      liquidity: (km.liquidity || 0) / 100,
      url: `https://kalshi.com/events/${event.event_ticker}`,
      rawData: { event, market: km },
    };
  }

  private mapCategory(kalshiCategory: string): string {
    const lower = kalshiCategory.toLowerCase();
    if (lower.includes('politic') || lower.includes('election')) return 'politics';
    if (lower.includes('sport')) return 'sports';
    if (lower.includes('econom') || lower.includes('financ')) return 'economics';
    if (lower.includes('crypto') || lower.includes('bitcoin')) return 'crypto';
    if (lower.includes('weather') || lower.includes('climate')) return 'weather';
    return 'other';
  }

  private extractCategory(ticker: string): string {
    if (ticker.includes('PRES') || ticker.includes('ELECT')) return 'politics';
    if (ticker.includes('NBA') || ticker.includes('NFL') || ticker.includes('MLB')) return 'sports';
    if (ticker.includes('ECON') || ticker.includes('FED') || ticker.includes('CPI')) return 'economics';
    if (ticker.includes('WEATHER') || ticker.includes('TEMP')) return 'weather';
    return 'other';
  }
}
