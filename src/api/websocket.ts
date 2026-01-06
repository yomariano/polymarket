import WebSocket from 'ws';
import { EventEmitter } from 'events';
import { logger } from '../utils/logger';
import { config } from '../config';

export interface PriceUpdate {
  marketId: string;
  tokenId: string;
  outcome: string;
  price: number;
  timestamp: Date;
}

export interface OrderBookUpdate {
  marketId: string;
  tokenId: string;
  bids: { price: number; size: number }[];
  asks: { price: number; size: number }[];
  timestamp: Date;
}

export interface WebSocketConfig {
  url: string;
  reconnectDelayMs: number;
  maxReconnectAttempts: number;
  pingIntervalMs: number;
  subscriptionBatchSize: number;
}

const DEFAULT_WS_CONFIG: WebSocketConfig = {
  url: 'wss://ws-subscriptions-clob.polymarket.com/ws/market',
  reconnectDelayMs: 1000,
  maxReconnectAttempts: 10,
  pingIntervalMs: 30000,
  subscriptionBatchSize: 50,
};

export class PolymarketWebSocket extends EventEmitter {
  private ws: WebSocket | null = null;
  private config: WebSocketConfig;
  private reconnectAttempts: number = 0;
  private isConnected: boolean = false;
  private pingInterval: NodeJS.Timeout | null = null;
  private subscribedMarkets: Set<string> = new Set();
  private messageQueue: string[] = [];

  constructor(wsConfig: Partial<WebSocketConfig> = {}) {
    super();
    this.config = { ...DEFAULT_WS_CONFIG, ...wsConfig };
  }

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        logger.info(`Connecting to WebSocket: ${this.config.url}`);
        this.ws = new WebSocket(this.config.url);

        this.ws.on('open', () => {
          logger.info('WebSocket connected');
          this.isConnected = true;
          this.reconnectAttempts = 0;
          this.startPingInterval();
          this.flushMessageQueue();
          this.emit('connected');
          resolve();
        });

        this.ws.on('message', (data: WebSocket.Data) => {
          this.handleMessage(data);
        });

        this.ws.on('close', (code, reason) => {
          logger.warn(`WebSocket closed: ${code} - ${reason}`);
          this.isConnected = false;
          this.stopPingInterval();
          this.emit('disconnected');
          this.attemptReconnect();
        });

        this.ws.on('error', (error) => {
          logger.error('WebSocket error:', error);
          this.emit('error', error);
          if (!this.isConnected) {
            reject(error);
          }
        });

        this.ws.on('pong', () => {
          logger.debug('Received pong');
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  private handleMessage(data: WebSocket.Data): void {
    try {
      const message = JSON.parse(data.toString());

      if (message.type === 'price_change') {
        const update: PriceUpdate = {
          marketId: message.market_id,
          tokenId: message.asset_id,
          outcome: message.outcome || '',
          price: parseFloat(message.price),
          timestamp: new Date(),
        };
        this.emit('price', update);
      } else if (message.type === 'book') {
        const update: OrderBookUpdate = {
          marketId: message.market_id || '',
          tokenId: message.asset_id,
          bids: (message.bids || []).map((b: any) => ({
            price: parseFloat(b.price),
            size: parseFloat(b.size),
          })),
          asks: (message.asks || []).map((a: any) => ({
            price: parseFloat(a.price),
            size: parseFloat(a.size),
          })),
          timestamp: new Date(),
        };
        this.emit('orderbook', update);
      } else if (message.type === 'trade') {
        this.emit('trade', message);
      }
    } catch (error) {
      logger.debug('Failed to parse WebSocket message:', error);
    }
  }

  subscribeToMarket(tokenId: string): void {
    const message = JSON.stringify({
      type: 'subscribe',
      channel: 'market',
      assets_ids: [tokenId],
    });

    if (this.isConnected && this.ws) {
      this.ws.send(message);
      this.subscribedMarkets.add(tokenId);
      logger.debug(`Subscribed to market: ${tokenId}`);
    } else {
      this.messageQueue.push(message);
    }
  }

  subscribeToMarkets(tokenIds: string[]): void {
    // Batch subscriptions to avoid overwhelming the server
    for (let i = 0; i < tokenIds.length; i += this.config.subscriptionBatchSize) {
      const batch = tokenIds.slice(i, i + this.config.subscriptionBatchSize);
      const message = JSON.stringify({
        type: 'subscribe',
        channel: 'market',
        assets_ids: batch,
      });

      if (this.isConnected && this.ws) {
        this.ws.send(message);
        batch.forEach(id => this.subscribedMarkets.add(id));
      } else {
        this.messageQueue.push(message);
      }
    }
    logger.info(`Subscribed to ${tokenIds.length} markets`);
  }

  unsubscribeFromMarket(tokenId: string): void {
    const message = JSON.stringify({
      type: 'unsubscribe',
      channel: 'market',
      assets_ids: [tokenId],
    });

    if (this.isConnected && this.ws) {
      this.ws.send(message);
      this.subscribedMarkets.delete(tokenId);
    }
  }

  private flushMessageQueue(): void {
    while (this.messageQueue.length > 0 && this.isConnected && this.ws) {
      const message = this.messageQueue.shift()!;
      this.ws.send(message);
    }
  }

  private startPingInterval(): void {
    this.pingInterval = setInterval(() => {
      if (this.isConnected && this.ws) {
        this.ws.ping();
        logger.debug('Sent ping');
      }
    }, this.config.pingIntervalMs);
  }

  private stopPingInterval(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  private async attemptReconnect(): Promise<void> {
    if (this.reconnectAttempts >= this.config.maxReconnectAttempts) {
      logger.error('Max reconnection attempts reached');
      this.emit('max_reconnect_reached');
      return;
    }

    this.reconnectAttempts++;
    const delay = this.config.reconnectDelayMs * Math.pow(2, this.reconnectAttempts - 1);
    logger.info(`Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);

    await new Promise(resolve => setTimeout(resolve, delay));

    try {
      await this.connect();
      // Resubscribe to all markets
      if (this.subscribedMarkets.size > 0) {
        this.subscribeToMarkets(Array.from(this.subscribedMarkets));
      }
    } catch (error) {
      logger.error('Reconnection failed:', error);
    }
  }

  disconnect(): void {
    this.stopPingInterval();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.isConnected = false;
    this.subscribedMarkets.clear();
    logger.info('WebSocket disconnected');
  }

  getConnectionStatus(): boolean {
    return this.isConnected;
  }

  getSubscribedMarkets(): string[] {
    return Array.from(this.subscribedMarkets);
  }
}
