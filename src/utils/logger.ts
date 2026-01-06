import { config } from '../config';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

class Logger {
  private minLevel: number;

  constructor() {
    this.minLevel = LOG_LEVELS[config.logLevel as LogLevel] || LOG_LEVELS.info;
  }

  private formatMessage(level: string, message: string, data?: unknown): string {
    const timestamp = new Date().toISOString();
    const dataStr = data ? ` ${JSON.stringify(data)}` : '';
    return `[${timestamp}] [${level.toUpperCase()}] ${message}${dataStr}`;
  }

  debug(message: string, data?: unknown): void {
    if (this.minLevel <= LOG_LEVELS.debug) {
      console.log(this.formatMessage('debug', message, data));
    }
  }

  info(message: string, data?: unknown): void {
    if (this.minLevel <= LOG_LEVELS.info) {
      console.log(this.formatMessage('info', message, data));
    }
  }

  warn(message: string, data?: unknown): void {
    if (this.minLevel <= LOG_LEVELS.warn) {
      console.warn(this.formatMessage('warn', message, data));
    }
  }

  error(message: string, data?: unknown): void {
    if (this.minLevel <= LOG_LEVELS.error) {
      console.error(this.formatMessage('error', message, data));
    }
  }

  opportunity(message: string, profit: number, profitPct: number): void {
    const highlight = '='.repeat(60);
    console.log('\n' + highlight);
    console.log(`ARBITRAGE OPPORTUNITY FOUND!`);
    console.log(`${message}`);
    console.log(`Expected Profit: $${profit.toFixed(4)} (${profitPct.toFixed(2)}%)`);
    console.log(highlight + '\n');
  }
}

export const logger = new Logger();
