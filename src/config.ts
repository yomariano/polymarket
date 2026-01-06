import dotenv from 'dotenv';
import { BotConfig } from './types';

dotenv.config();

export const config: BotConfig = {
  apiUrl: process.env.POLYMARKET_API_URL || 'https://clob.polymarket.com',
  gammaApiUrl: process.env.POLYMARKET_GAMMA_API_URL || 'https://gamma-api.polymarket.com',
  privateKey: process.env.PRIVATE_KEY || '',
  walletAddress: process.env.WALLET_ADDRESS || '',
  minProfitThreshold: parseFloat(process.env.MIN_PROFIT_THRESHOLD || '0.01'),
  maxPositionSize: parseFloat(process.env.MAX_POSITION_SIZE || '100'),
  scanIntervalMs: parseInt(process.env.SCAN_INTERVAL_MS || '5000', 10),
  dryRun: process.env.DRY_RUN !== 'false',
  logLevel: process.env.LOG_LEVEL || 'info',
};

export function validateConfig(): void {
  if (!config.dryRun) {
    if (!config.privateKey) {
      throw new Error('PRIVATE_KEY is required for live trading');
    }
    if (!config.walletAddress) {
      throw new Error('WALLET_ADDRESS is required for live trading');
    }
  }
}
