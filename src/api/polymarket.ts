import axios, { AxiosInstance } from 'axios';
import { Market, OrderBook, MarketPrices, OutcomePrice } from '../types';
import { config } from '../config';

export class PolymarketClient {
  private clobClient: AxiosInstance;
  private gammaClient: AxiosInstance;

  constructor() {
    this.clobClient = axios.create({
      baseURL: config.apiUrl,
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    this.gammaClient = axios.create({
      baseURL: config.gammaApiUrl,
      timeout: 10000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  async getMarkets(limit: number = 100, offset: number = 0): Promise<Market[]> {
    try {
      const response = await this.gammaClient.get('/markets', {
        params: {
          limit,
          offset,
          active: true,
          closed: false,
        },
      });
      return response.data;
    } catch (error) {
      console.error('Error fetching markets:', error);
      throw error;
    }
  }

  async getMarket(marketId: string): Promise<Market> {
    try {
      const response = await this.gammaClient.get(`/markets/${marketId}`);
      return response.data;
    } catch (error) {
      console.error(`Error fetching market ${marketId}:`, error);
      throw error;
    }
  }

  async getOrderBook(tokenId: string): Promise<OrderBook> {
    try {
      const response = await this.clobClient.get('/book', {
        params: { token_id: tokenId },
      });
      return response.data;
    } catch (error) {
      console.error(`Error fetching order book for ${tokenId}:`, error);
      throw error;
    }
  }

  async getMarketPrices(market: Market): Promise<MarketPrices> {
    const outcomes: OutcomePrice[] = [];

    for (const token of market.tokens) {
      try {
        const orderBook = await this.getOrderBook(token.token_id);

        const bestBid = orderBook.bids.length > 0
          ? parseFloat(orderBook.bids[0].price)
          : 0;
        const bestAsk = orderBook.asks.length > 0
          ? parseFloat(orderBook.asks[0].price)
          : 1;

        outcomes.push({
          outcome: token.outcome,
          tokenId: token.token_id,
          bestBid,
          bestAsk,
          midPrice: (bestBid + bestAsk) / 2,
        });
      } catch (error) {
        console.error(`Error getting prices for token ${token.token_id}:`, error);
      }
    }

    const totalProbability = outcomes.reduce((sum, o) => sum + o.midPrice, 0);

    return {
      marketId: market.id,
      question: market.question,
      outcomes,
      totalProbability,
      timestamp: new Date(),
    };
  }

  async getMidPrice(tokenId: string): Promise<number> {
    try {
      const response = await this.clobClient.get('/midpoint', {
        params: { token_id: tokenId },
      });
      return parseFloat(response.data.mid);
    } catch (error) {
      console.error(`Error fetching mid price for ${tokenId}:`, error);
      throw error;
    }
  }

  async getActiveMarkets(): Promise<Market[]> {
    const allMarkets: Market[] = [];
    let offset = 0;
    const limit = 100;
    let hasMore = true;

    while (hasMore) {
      const markets = await this.getMarkets(limit, offset);
      allMarkets.push(...markets);

      if (markets.length < limit) {
        hasMore = false;
      } else {
        offset += limit;
      }

      // Rate limiting
      await this.sleep(100);
    }

    return allMarkets.filter(m => m.active && !m.closed);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
