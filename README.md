# Polymarket Arbitrage Bot

An automated arbitrage detection and execution bot for Polymarket prediction markets with latency-aware execution.

## Features

- **Binary Market Arbitrage**: Detects when YES + NO prices don't sum to $1
- **Multi-Outcome Arbitrage**: Finds mispricing in markets with 3+ outcomes
- **Spread Detection**: Identifies negative bid-ask spreads
- **Latency Monitoring**: Tracks API response times and adjusts strategy
- **Timing-Aware Execution**: Skips stale opportunities to reduce failed trades
- **Dry Run Mode**: Test strategies without executing real trades

## Installation

```bash
npm install
```

## Configuration

Copy `.env.example` to `.env` and configure:

```bash
cp .env.example .env
```

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `POLYMARKET_API_URL` | CLOB API endpoint | `https://clob.polymarket.com` |
| `POLYMARKET_GAMMA_API_URL` | Gamma API endpoint | `https://gamma-api.polymarket.com` |
| `PRIVATE_KEY` | Wallet private key (required for live trading) | - |
| `WALLET_ADDRESS` | Wallet address | - |
| `MIN_PROFIT_THRESHOLD` | Minimum profit to trigger trade (in $) | `0.01` |
| `MAX_POSITION_SIZE` | Maximum position size per trade | `100` |
| `SCAN_INTERVAL_MS` | Time between market scans (ms) | `5000` |
| `DRY_RUN` | Run without executing trades | `true` |
| `LOG_LEVEL` | Logging verbosity (debug/info/warn/error) | `info` |
| `CHECK_REGIONS` | Test latency to AWS regions on startup | `false` |

## Usage

### Development Mode
```bash
npm run dev
```

### Production Mode
```bash
npm run build
npm start
```

### Test AWS Region Latency
```bash
CHECK_REGIONS=true npm run dev
```

## Infrastructure & Latency

### Polymarket Infrastructure

| Component | Details |
|-----------|---------|
| **CDN** | Cloudflare (anycast network) |
| **Origin Servers** | Likely AWS US-East (based on S3 bucket location) |
| **S3 Bucket** | `us-east-2` (Ohio) |
| **WebSocket** | `wss://ws-subscriptions-clob.polymarket.com` |

### API Endpoints

| Service | URL |
|---------|-----|
| CLOB API | `https://clob.polymarket.com` |
| Gamma API | `https://gamma-api.polymarket.com` |
| Data API | `https://data-api.polymarket.com` |
| WebSocket | `wss://ws-subscriptions-clob.polymarket.com/ws/` |

### Latency Considerations

Polymarket uses **Cloudflare** as a reverse proxy, which means:
- Your requests first hit the nearest Cloudflare edge server
- Cloudflare then routes to Polymarket's origin servers (likely AWS US-East)
- The real latency bottleneck is often Cloudflare -> Origin, not Client -> Cloudflare

### Recommended Hosting for Low Latency

| Option | Expected Latency | Cost | Notes |
|--------|-----------------|------|-------|
| **AWS US-East-1** (N. Virginia) | 20-40ms | ~$50-100/mo | Best balance of cost/performance |
| **AWS US-East-2** (Ohio) | 20-40ms | ~$50-100/mo | S3 bucket is here |
| **Equinix NY5/NY9** | <5ms | $500-2000+/mo | Professional HFT colocation |
| **Cloudflare Workers** | <10ms | $5-50/mo | Limited compute, edge execution |

### Timing Strategy

The bot includes timing-aware execution that:
1. Measures latency on every scan cycle
2. Tracks price data freshness
3. Calculates execution success probability
4. Skips opportunities where timing risk exceeds expected profit
5. Adjusts position sizes based on latency confidence

```
Price Age + Network Latency + Safety Margin = Total Timing Risk

< 150ms = 95% success probability
< 300ms = 80% success probability
< 500ms = 50% success probability
> 500ms = Skip trade
```

## Arbitrage Strategies

### 1. Binary Market Arbitrage
In binary markets (YES/NO outcomes):
- If `YES_ask + NO_ask < $1`: Buy both outcomes, guaranteed profit
- If `YES_bid + NO_bid > $1`: Sell both outcomes, guaranteed profit

### 2. Multi-Outcome Arbitrage
For markets with multiple outcomes:
- If sum of all ask prices < $1: Buy all outcomes, one will pay $1

### 3. Spread Arbitrage
- Detects when bid > ask for any outcome (negative spread)

## Project Structure

```
src/
├── api/
│   ├── polymarket.ts   # Polymarket API client
│   └── trader.ts       # Trade execution logic
├── strategies/
│   ├── arbitrage.ts    # Arbitrage detection algorithms
│   └── timing.ts       # Timing-aware execution logic
├── types/
│   └── index.ts        # TypeScript type definitions
├── utils/
│   ├── logger.ts       # Logging utility
│   └── latency.ts      # Latency monitoring
├── config.ts           # Configuration management
└── index.ts            # Main entry point
```

## Realistic Expectations

Most simple arbitrage opportunities on Polymarket are captured by sophisticated market makers with:
- Direct API relationships
- Co-located servers in the same datacenter
- Sub-millisecond execution pipelines
- Large capital reserves

Better opportunities may exist in:
- **Cross-market arbitrage**: Polymarket vs Kalshi, PredictIt, or other platforms
- **Event-driven trading**: Fast reaction to news before prices adjust
- **Liquidity provision**: Earning spread as a market maker

## Disclaimer

This bot is for educational purposes only. Trading on prediction markets involves financial risk. Always:
- Start with dry run mode enabled
- Use small position sizes when testing live
- Understand the risks before trading
- Comply with all applicable laws and regulations
- Be aware that US users face restrictions on Polymarket

## Resources

- [Polymarket CLOB Documentation](https://docs.polymarket.com/developers/CLOB/introduction)
- [Polymarket API Endpoints](https://docs.polymarket.com/quickstart/reference/endpoints)
- [Real-Time Data Socket](https://docs.polymarket.com/developers/RTDS/RTDS-overview)
- [Python CLOB Client](https://github.com/Polymarket/py-clob-client)
