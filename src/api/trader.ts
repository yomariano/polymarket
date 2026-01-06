import { ethers } from 'ethers';
import { TradeOrder, ArbitrageOpportunity } from '../types';
import { config } from '../config';
import { logger } from '../utils/logger';

export class Trader {
  private wallet: ethers.Wallet | null = null;

  constructor() {
    if (config.privateKey && !config.dryRun) {
      try {
        this.wallet = new ethers.Wallet(config.privateKey);
        logger.info(`Wallet initialized: ${this.wallet.address}`);
      } catch (error) {
        logger.error('Failed to initialize wallet', error);
      }
    }
  }

  async executeTrade(order: TradeOrder): Promise<boolean> {
    if (config.dryRun) {
      logger.info(`[DRY RUN] Would execute trade:`, {
        tokenId: order.tokenId,
        side: order.side,
        price: order.price,
        size: order.size,
      });
      return true;
    }

    if (!this.wallet) {
      logger.error('Cannot execute trade: wallet not initialized');
      return false;
    }

    try {
      // In production, this would interact with Polymarket's CLOB
      // via their official SDK or direct API calls with signed orders
      logger.info(`Executing trade:`, order);

      // Placeholder for actual trade execution
      // Would need to:
      // 1. Create order with proper signature
      // 2. Submit to CLOB API
      // 3. Monitor for fill

      return true;
    } catch (error) {
      logger.error('Trade execution failed', error);
      return false;
    }
  }

  async executeArbitrage(opportunity: ArbitrageOpportunity, quantity: number): Promise<boolean> {
    logger.info(`Executing arbitrage: ${opportunity.description}`);

    const orders: TradeOrder[] = opportunity.tokens.map(token => ({
      tokenId: token.tokenId,
      side: token.action === 'buy' ? 'BUY' : 'SELL',
      price: token.price,
      size: quantity,
      marketId: opportunity.market.id,
    }));

    if (config.dryRun) {
      logger.info(`[DRY RUN] Would execute ${orders.length} orders for arbitrage:`);
      orders.forEach((order, i) => {
        logger.info(`  Order ${i + 1}: ${order.side} ${order.size} @ ${order.price}`);
      });
      return true;
    }

    // Execute all orders
    const results = await Promise.all(orders.map(order => this.executeTrade(order)));
    const allSuccessful = results.every(r => r);

    if (allSuccessful) {
      logger.info(`Arbitrage executed successfully`);
    } else {
      logger.error(`Some orders failed in arbitrage execution`);
    }

    return allSuccessful;
  }

  getWalletAddress(): string | null {
    return this.wallet?.address || null;
  }
}
