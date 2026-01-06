# Polymarket Arbitrage Bot

An automated arbitrage detection and execution bot for Polymarket prediction markets.

## Features

- **Binary Market Arbitrage**: Detects when YES + NO prices don't sum to $1
- **Multi-Outcome Arbitrage**: Finds mispricing in markets with 3+ outcomes
- **Spread Detection**: Identifies negative bid-ask spreads
- **Dry Run Mode**: Test strategies without executing real trades
- **Configurable Thresholds**: Set minimum profit requirements and position sizes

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

### Watch Mode (for development)
```bash
npm run watch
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
│   └── arbitrage.ts    # Arbitrage detection algorithms
├── types/
│   └── index.ts        # TypeScript type definitions
├── utils/
│   └── logger.ts       # Logging utility
├── config.ts           # Configuration management
└── index.ts            # Main entry point
```

## Disclaimer

This bot is for educational purposes only. Trading on prediction markets involves financial risk. Always:
- Start with dry run mode enabled
- Use small position sizes when testing live
- Understand the risks before trading
- Comply with all applicable laws and regulations
