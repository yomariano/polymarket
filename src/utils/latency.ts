import axios from 'axios';
import { config } from '../config';
import { logger } from './logger';

interface LatencyMetrics {
  dns: number;
  connect: number;
  ttfb: number;
  total: number;
  timestamp: Date;
}

export class LatencyMonitor {
  private metrics: LatencyMetrics[] = [];
  private maxSamples = 100;

  async measureLatency(): Promise<LatencyMetrics> {
    const start = Date.now();

    try {
      const response = await axios.get(`${config.apiUrl}/time`, {
        timeout: 5000,
      });

      const total = Date.now() - start;

      const metric: LatencyMetrics = {
        dns: 0, // Would need lower-level access
        connect: 0,
        ttfb: total,
        total,
        timestamp: new Date(),
      };

      this.addMetric(metric);
      return metric;
    } catch (error) {
      throw new Error(`Latency measurement failed: ${error}`);
    }
  }

  private addMetric(metric: LatencyMetrics): void {
    this.metrics.push(metric);
    if (this.metrics.length > this.maxSamples) {
      this.metrics.shift();
    }
  }

  getAverageLatency(): number {
    if (this.metrics.length === 0) return 0;
    const sum = this.metrics.reduce((acc, m) => acc + m.total, 0);
    return sum / this.metrics.length;
  }

  getP99Latency(): number {
    if (this.metrics.length === 0) return 0;
    const sorted = [...this.metrics].sort((a, b) => a.total - b.total);
    const p99Index = Math.floor(sorted.length * 0.99);
    return sorted[p99Index].total;
  }

  getMinLatency(): number {
    if (this.metrics.length === 0) return 0;
    return Math.min(...this.metrics.map(m => m.total));
  }

  logStats(): void {
    logger.info('Latency Statistics:', {
      samples: this.metrics.length,
      avgMs: this.getAverageLatency().toFixed(2),
      minMs: this.getMinLatency().toFixed(2),
      p99Ms: this.getP99Latency().toFixed(2),
    });
  }
}

export async function findOptimalRegion(): Promise<void> {
  const regions = [
    { name: 'AWS US-East-1', endpoint: 'https://ec2.us-east-1.amazonaws.com' },
    { name: 'AWS US-East-2', endpoint: 'https://ec2.us-east-2.amazonaws.com' },
    { name: 'AWS US-West-1', endpoint: 'https://ec2.us-west-1.amazonaws.com' },
    { name: 'AWS EU-West-1', endpoint: 'https://ec2.eu-west-1.amazonaws.com' },
  ];

  logger.info('Testing latency to AWS regions...');

  for (const region of regions) {
    try {
      const start = Date.now();
      await axios.get(region.endpoint, { timeout: 5000 });
      const latency = Date.now() - start;
      logger.info(`${region.name}: ${latency}ms`);
    } catch {
      logger.debug(`${region.name}: Failed to connect`);
    }
  }
}
