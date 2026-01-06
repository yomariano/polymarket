import axios, { AxiosInstance } from 'axios';
import { Platform, NormalizedMarket, NormalizedOutcome, PlatformClient } from '../../types/platforms';
import { logger } from '../../utils/logger';

interface PredictItContract {
  id: number;
  name: string;
  shortName: string;
  status: string;
  lastTradePrice: number;
  bestBuyYesCost: number;
  bestBuyNoCost: number;
  bestSellYesCost: number;
  bestSellNoCost: number;
  lastClosePrice: number;
}

interface PredictItMarket {
  id: number;
  name: string;
  shortName: string;
  image: string;
  url: string;
  contracts: PredictItContract[];
  status?: string;
}

interface PredictItResponse {
  markets: PredictItMarket[];
}

export class PredictItClient implements PlatformClient {
  name: Platform = 'predictit';
  private client: AxiosInstance;
  private baseUrl = 'https://www.predictit.org/api/marketdata';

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
      const response = await this.client.get<PredictItResponse>('/all/');
      const piMarkets = response.data.markets || [];

      for (const pm of piMarkets) {
        // Skip markets with no active contracts
        const activeContracts = pm.contracts.filter(c => c.status === 'Open');
        if (activeContracts.length === 0) continue;

        const normalized = this.normalizeMarket(pm);
        if (normalized) {
          markets.push(normalized);
        }
      }

      logger.debug(`PredictIt: Fetched ${markets.length} markets`);
    } catch (error: any) {
      logger.error('PredictIt API error:', error.message);
    }

    return markets;
  }

  async getMarket(id: string): Promise<NormalizedMarket | null> {
    try {
      const response = await this.client.get(`/markets/${id}/`);
      return this.normalizeMarket(response.data);
    } catch (error) {
      return null;
    }
  }

  private normalizeMarket(pm: PredictItMarket): NormalizedMarket | null {
    if (!pm || !pm.contracts) return null;

    const outcomes: NormalizedOutcome[] = pm.contracts
      .filter(c => c.status === 'Open')
      .map(c => ({
        id: c.id.toString(),
        name: c.name,
        yesAsk: c.bestBuyYesCost || 0,
        yesBid: c.bestSellYesCost || 0,
        noAsk: c.bestBuyNoCost || 0,
        noBid: c.bestSellNoCost || 0,
        lastPrice: c.lastTradePrice || 0,
      }));

    if (outcomes.length === 0) return null;

    return {
      platform: 'predictit',
      id: pm.id.toString(),
      question: pm.name,
      category: this.extractCategory(pm.name),
      outcomes,
      endDate: null, // PredictIt doesn't provide end dates in API
      volume: 0, // Not provided in API
      liquidity: 0,
      url: pm.url,
      rawData: pm,
    };
  }

  private extractCategory(name: string): string {
    const lower = name.toLowerCase();
    if (lower.includes('president') || lower.includes('senate') || lower.includes('house') ||
        lower.includes('governor') || lower.includes('election') || lower.includes('trump') ||
        lower.includes('biden') || lower.includes('congress')) {
      return 'politics';
    }
    if (lower.includes('fed') || lower.includes('rate') || lower.includes('inflation') ||
        lower.includes('gdp') || lower.includes('unemployment')) {
      return 'economics';
    }
    return 'other';
  }
}
