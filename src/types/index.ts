export interface Market {
  id: string;
  question: string;
  conditionId: string;
  slug: string;
  endDate: string;
  liquidity: string;
  volume: string;
  outcomes: string[];
  outcomePrices: string[];
  active: boolean;
  closed: boolean;
  tokens: Token[];
}

export interface Token {
  token_id: string;
  outcome: string;
  price: number;
  winner: boolean;
}

export interface OrderBookEntry {
  price: string;
  size: string;
}

export interface OrderBook {
  market: string;
  asset_id: string;
  bids: OrderBookEntry[];
  asks: OrderBookEntry[];
  timestamp: string;
}

export interface ArbitrageOpportunity {
  type: 'binary_spread' | 'multi_outcome' | 'cross_market';
  market: Market;
  description: string;
  expectedProfit: number;
  profitPercentage: number;
  tokens: TokenOpportunity[];
  timestamp: Date;
}

export interface TokenOpportunity {
  tokenId: string;
  outcome: string;
  action: 'buy' | 'sell';
  price: number;
  quantity: number;
}

export interface TradeOrder {
  tokenId: string;
  side: 'BUY' | 'SELL';
  price: number;
  size: number;
  marketId: string;
}

export interface BotConfig {
  apiUrl: string;
  gammaApiUrl: string;
  privateKey: string;
  walletAddress: string;
  minProfitThreshold: number;
  maxPositionSize: number;
  scanIntervalMs: number;
  dryRun: boolean;
  logLevel: string;
}

export interface MarketPrices {
  marketId: string;
  question: string;
  outcomes: OutcomePrice[];
  totalProbability: number;
  timestamp: Date;
}

export interface OutcomePrice {
  outcome: string;
  tokenId: string;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
}
