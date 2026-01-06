import axios, { AxiosInstance } from 'axios';
import { Platform, NormalizedMarket, NormalizedOutcome, PlatformClient } from '../../types/platforms';
import { logger } from '../../utils/logger';

interface MyriadOutcome {
  id: number;
  marketId: number;
  title: string;
  price: number;
  priceChange24h: number;
  shares: number;
  sharesHeld: number;
  holders: number;
  closingPrice: number | null;
  imageUrl: string | null;
}

interface MyriadMarket {
  id: number;
  networkId: number;
  slug: string;
  title: string;
  description: string;
  liquidity?: number;
  volume?: number;
  state?: string;
  category?: string;
  topics?: string[];
  expiresAt: string | null;
  createdAt: string;
  resolutionSource?: string;
  outcomes: MyriadOutcome[];
  fee?: number;
}

export class MyriadClient implements PlatformClient {
  name: Platform = 'myriad';
  private client: AxiosInstance;
  private baseUrl = 'https://myriad.markets';

  constructor() {
    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 30000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ArbitrageBot/1.0)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
  }

  async getMarkets(): Promise<NormalizedMarket[]> {
    const markets: NormalizedMarket[] = [];

    try {
      // Fetch the markets page which contains embedded JSON data
      const response = await this.client.get('/markets');
      const html = response.data;

      // Extract embedded market data from __remixContext
      const myriadMarkets = this.extractMarketsFromHtml(html);

      for (const mm of myriadMarkets) {
        // Skip closed/resolved markets
        if (mm.state !== 'open') continue;

        // Skip markets without outcomes
        if (!mm.outcomes || mm.outcomes.length === 0) continue;

        const normalized = this.normalizeMarket(mm);
        if (normalized) {
          markets.push(normalized);
        }
      }

      logger.debug(`Myriad: Fetched ${markets.length} markets`);
    } catch (error: any) {
      logger.error('Myriad scraping error:', error.message);
    }

    return markets;
  }

  async getMarket(id: string): Promise<NormalizedMarket | null> {
    try {
      // Fetch specific market page
      const response = await this.client.get(`/markets/${id}`);
      const html = response.data;

      const markets = this.extractMarketsFromHtml(html);
      const market = markets.find(m => m.id.toString() === id || m.slug === id);

      if (market) {
        return this.normalizeMarket(market);
      }
    } catch (error) {
      logger.error(`Failed to fetch Myriad market ${id}`);
    }
    return null;
  }

  /**
   * Extract market data from embedded __remixContext in HTML
   */
  private extractMarketsFromHtml(html: string): MyriadMarket[] {
    const markets: MyriadMarket[] = [];

    try {
      // Look for __remixContext JSON in the page
      // The context is a large JSON object, we need to extract it carefully
      const startMarker = 'window.__remixContext = ';
      const startIdx = html.indexOf(startMarker);

      if (startIdx === -1) {
        logger.debug('Myriad: __remixContext not found');
        return markets;
      }

      // Find the end of the JSON object (it ends with }; before </script>)
      const jsonStart = startIdx + startMarker.length;
      let braceCount = 0;
      let jsonEnd = jsonStart;
      let inString = false;
      let escapeNext = false;

      for (let i = jsonStart; i < html.length && i < jsonStart + 500000; i++) {
        const char = html[i];

        if (escapeNext) {
          escapeNext = false;
          continue;
        }

        if (char === '\\' && inString) {
          escapeNext = true;
          continue;
        }

        if (char === '"' && !escapeNext) {
          inString = !inString;
          continue;
        }

        if (!inString) {
          if (char === '{') braceCount++;
          if (char === '}') {
            braceCount--;
            if (braceCount === 0) {
              jsonEnd = i + 1;
              break;
            }
          }
        }
      }

      const jsonStr = html.substring(jsonStart, jsonEnd);
      const contextData = JSON.parse(jsonStr);

      // Navigate to loader data - markets are in routes/markets._index
      const loaderData = contextData?.state?.loaderData;

      if (loaderData) {
        // Check routes/markets._index for paginatedMarkets
        const marketsIndex = loaderData['routes/markets._index'];
        if (marketsIndex?.paginatedMarkets?.initialData?.data) {
          const marketData = marketsIndex.paginatedMarkets.initialData.data;
          if (Array.isArray(marketData)) {
            markets.push(...marketData);
            logger.debug(`Myriad: Found ${marketData.length} markets in paginatedMarkets`);
          }
        }

        // Also check for direct markets array
        if (marketsIndex?.markets && Array.isArray(marketsIndex.markets)) {
          markets.push(...marketsIndex.markets);
        }
      }

    } catch (error: any) {
      logger.error('Failed to parse Myriad page data:', error.message);
    }

    return markets;
  }

  private normalizeMarket(mm: MyriadMarket): NormalizedMarket | null {
    if (!mm || !mm.outcomes || mm.outcomes.length === 0) return null;

    // For binary markets, we need YES and NO outcomes
    // Myriad outcomes have price in 0-1 range (probability)
    const outcomes: NormalizedOutcome[] = mm.outcomes.map(o => {
      const price = o.price || 0;
      return {
        id: o.id.toString(),
        name: o.title || 'Unknown',
        // For AMM-based markets, ask/bid spread is typically small
        // We approximate with the current price plus ~3% fee
        yesAsk: Math.min(price * 1.03, 1), // ~3% fee on buy
        yesBid: price * 0.97, // ~3% fee on sell
        noAsk: Math.min((1 - price) * 1.03, 1),
        noBid: (1 - price) * 0.97,
        lastPrice: price,
      };
    });

    // Parse expiration date
    let endDate: Date | null = null;
    if (mm.expiresAt) {
      const parsed = new Date(mm.expiresAt);
      // Ignore far-future dates (perpetual markets)
      if (parsed.getFullYear() < 2100) {
        endDate = parsed;
      }
    }

    // Calculate liquidity from shares if not provided
    const liquidity = mm.liquidity || mm.outcomes.reduce((sum, o) => sum + (o.sharesHeld || 0), 0);

    return {
      platform: 'myriad',
      id: mm.id.toString(),
      question: mm.title,
      category: this.extractCategory(mm),
      outcomes,
      endDate,
      volume: mm.volume || 0,
      liquidity,
      url: `${this.baseUrl}/markets/${mm.slug || mm.id}`,
      rawData: mm,
    };
  }

  private extractCategory(mm: MyriadMarket): string {
    // Use Myriad's category if available
    if (mm.category) {
      const cat = mm.category.toLowerCase();
      if (cat.includes('politic') || cat.includes('election')) return 'politics';
      if (cat.includes('sport')) return 'sports';
      if (cat.includes('crypto') || cat.includes('bitcoin') || cat.includes('ethereum')) return 'crypto';
      if (cat.includes('econom') || cat.includes('finance')) return 'economics';
    }

    // Fallback: extract from title/topics
    const lower = (mm.title + ' ' + (mm.topics || []).join(' ')).toLowerCase();

    if (lower.includes('president') || lower.includes('election') || lower.includes('trump') ||
        lower.includes('biden') || lower.includes('congress') || lower.includes('senate')) {
      return 'politics';
    }
    if (lower.includes('bitcoin') || lower.includes('ethereum') || lower.includes('crypto') ||
        lower.includes('btc') || lower.includes('eth')) {
      return 'crypto';
    }
    if (lower.includes('fed') || lower.includes('inflation') || lower.includes('gdp') ||
        lower.includes('rate') || lower.includes('cpi')) {
      return 'economics';
    }
    if (lower.includes('nba') || lower.includes('nfl') || lower.includes('world cup') ||
        lower.includes('championship') || lower.includes('super bowl')) {
      return 'sports';
    }

    return 'other';
  }
}
