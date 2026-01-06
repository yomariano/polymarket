export type Platform = 'polymarket' | 'kalshi' | 'predictit';

export interface NormalizedMarket {
  platform: Platform;
  id: string;
  question: string;
  category: string;
  outcomes: NormalizedOutcome[];
  endDate: Date | null;
  volume: number;
  liquidity: number;
  url: string;
  rawData: unknown;
}

export interface NormalizedOutcome {
  id: string;
  name: string;
  yesAsk: number;   // Price to buy YES
  yesBid: number;   // Price to sell YES
  noAsk: number;    // Price to buy NO
  noBid: number;    // Price to sell NO
  lastPrice: number;
}

export interface CrossPlatformOpportunity {
  market1: NormalizedMarket;
  market2: NormalizedMarket;
  outcome1: NormalizedOutcome;
  outcome2: NormalizedOutcome;
  type: 'price_discrepancy' | 'arbitrage';
  description: string;
  priceDiff: number;
  priceDiffPct: number;
  potentialProfit: number;
  profitPct: number;
  confidence: number; // 0-1 how confident we are markets are the same
  timestamp: Date;
}

export interface MarketMatch {
  market1: NormalizedMarket;
  market2: NormalizedMarket;
  confidence: number;
  matchedKeywords: string[];
}

export interface PlatformClient {
  name: Platform;
  getMarkets(): Promise<NormalizedMarket[]>;
  getMarket(id: string): Promise<NormalizedMarket | null>;
}
