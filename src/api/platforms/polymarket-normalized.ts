import axios, { AxiosInstance } from 'axios';
import { Platform, NormalizedMarket, NormalizedOutcome, PlatformClient } from '../../types/platforms';
import { logger } from '../../utils/logger';

interface PolymarketToken {
  token_id: string;
  outcome: string;
  price: number;
}

interface PolymarketMarket {
  condition_id: string;
  question_id: string;
  question: string;
  description: string;
  market_slug: string;
  tokens: PolymarketToken[];
  end_date_iso: string;
  category?: string;
  volume?: number;
  liquidity?: number;
}

export class PolymarketNormalizedClient implements PlatformClient {
  name: Platform = 'polymarket';
  private clobClient: AxiosInstance;
  private gammaClient: AxiosInstance;

  constructor() {
    this.clobClient = axios.create({
      baseURL: 'https://clob.polymarket.com',
      timeout: 15000,
    });

    this.gammaClient = axios.create({
      baseURL: 'https://gamma-api.polymarket.com',
      timeout: 15000,
    });
  }

  async getMarkets(): Promise<NormalizedMarket[]> {
    const markets: NormalizedMarket[] = [];

    try {
      // Use sampling-markets for active markets with tokens
      const response = await this.clobClient.get('/sampling-markets', {
        params: { limit: 200 },
      });

      const pmMarkets: PolymarketMarket[] = response.data.data || response.data || [];

      for (const pm of pmMarkets) {
        if (!pm.tokens || pm.tokens.length < 2) continue;

        const normalized = await this.normalizeMarket(pm);
        if (normalized) {
          markets.push(normalized);
        }
      }

      logger.debug(`Polymarket: Fetched ${markets.length} markets`);
    } catch (error: any) {
      logger.error('Polymarket API error:', error.message);
    }

    return markets;
  }

  async getMarket(id: string): Promise<NormalizedMarket | null> {
    try {
      const response = await this.gammaClient.get(`/markets/${id}`);
      return this.normalizeMarket(response.data);
    } catch (error) {
      return null;
    }
  }

  async getOrderBook(tokenId: string): Promise<{ bids: any[]; asks: any[] } | null> {
    try {
      const response = await this.clobClient.get('/book', {
        params: { token_id: tokenId },
      });
      return response.data;
    } catch {
      return null;
    }
  }

  private async normalizeMarket(pm: PolymarketMarket): Promise<NormalizedMarket | null> {
    if (!pm || !pm.tokens || pm.tokens.length < 2) return null;

    // For binary markets, get order book prices
    const outcomes: NormalizedOutcome[] = [];

    for (const token of pm.tokens) {
      const book = await this.getOrderBook(token.token_id);

      const yesAsk = book?.asks?.[0] ? parseFloat(book.asks[0].price) : token.price;
      const yesBid = book?.bids?.[0] ? parseFloat(book.bids[0].price) : 0;

      outcomes.push({
        id: token.token_id,
        name: token.outcome,
        yesAsk,
        yesBid,
        noAsk: 1 - yesBid, // Inverse for NO
        noBid: 1 - yesAsk,
        lastPrice: token.price,
      });
    }

    return {
      platform: 'polymarket',
      id: pm.condition_id || pm.question_id,
      question: pm.question,
      category: this.extractCategory(pm.question, pm.description),
      outcomes,
      endDate: pm.end_date_iso ? new Date(pm.end_date_iso) : null,
      volume: pm.volume || 0,
      liquidity: pm.liquidity || 0,
      url: `https://polymarket.com/event/${pm.market_slug}`,
      rawData: pm,
    };
  }

  private extractCategory(question: string, description?: string): string {
    const text = `${question} ${description || ''}`.toLowerCase();

    if (text.includes('president') || text.includes('senate') || text.includes('election') ||
        text.includes('trump') || text.includes('biden') || text.includes('congress') ||
        text.includes('governor') || text.includes('political')) {
      return 'politics';
    }
    if (text.includes('nba') || text.includes('nfl') || text.includes('mlb') ||
        text.includes('super bowl') || text.includes('championship') || text.includes('world cup')) {
      return 'sports';
    }
    if (text.includes('fed') || text.includes('interest rate') || text.includes('inflation') ||
        text.includes('gdp') || text.includes('unemployment') || text.includes('recession')) {
      return 'economics';
    }
    if (text.includes('bitcoin') || text.includes('ethereum') || text.includes('crypto')) {
      return 'crypto';
    }
    return 'other';
  }
}
