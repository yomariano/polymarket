# Polymarket Cross-Platform Arbitrage Bot

An automated arbitrage detection bot for prediction markets. Scans **Polymarket**, **Kalshi**, and **Myriad** for price discrepancies and arbitrage opportunities.

## Features

- **Cross-Platform Scanning**: Compare prices across Polymarket, Kalshi, and Myriad
- **Smart Market Matching**: AI-powered matching of equivalent markets across platforms
- **Real-Time Monitoring**: WebSocket support for live price updates
- **Paper Trading Mode**: Test strategies without risking real money
- **Parallel Execution**: Scan multiple markets simultaneously
- **Latency Monitoring**: Tracks API response times

## Quick Start

```bash
# Install dependencies
npm install

# Run paper trading scan (Polymarket only)
npm run paper

# Run cross-platform scan
npm run cross

# Run continuous monitoring (every 60 seconds)
npm run cross:continuous
```

---

# Platform Setup Guides

## 1. Polymarket Setup (Crypto-Based)

Polymarket is a decentralized prediction market on the Polygon blockchain using USDC stablecoin.

### Requirements
- Crypto wallet (MetaMask, Coinbase Wallet, or email login)
- USDC on Polygon network
- No KYC required for most regions

### Step-by-Step Setup

#### Step 1: Create/Connect Wallet
1. Go to [polymarket.com](https://polymarket.com)
2. Click **"Log In"** in the top right
3. Choose your login method:
   - **Email** (easiest): Creates a custodial wallet for you
   - **Wallet**: Connect MetaMask, Coinbase Wallet, or WalletConnect

#### Step 2: Fund Your Account

**Option A - Credit/Debit Card (Fastest, ~3% fee):**
1. Click your profile icon → **"Deposit"**
2. Select **"Card"** payment method
3. Enter amount and complete purchase
4. USDC arrives instantly

**Option B - Crypto Transfer (Cheapest):**
1. Buy USDC on an exchange (Coinbase, Kraken, Binance)
2. Click profile → **"Deposit"** → **"Crypto"**
3. Copy your Polygon wallet address
4. Withdraw USDC from exchange to this address
5. **IMPORTANT**: Select **"Polygon"** network, NOT Ethereum!
6. Funds arrive in 5-15 minutes

**Option C - Bridge from Ethereum:**
1. Use [Portal Bridge](https://portalbridge.com) or [Polygon Bridge](https://wallet.polygon.technology)
2. Bridge USDC from Ethereum mainnet to Polygon
3. Costs ~$5-20 in Ethereum gas fees

#### Step 3: Generate API Keys
1. Click your profile icon → **"Settings"**
2. Scroll to **"API Keys"** section
3. Click **"Create API Key"**
4. Set a passphrase (save this!)
5. Copy and save:
   - API Key
   - API Secret
   - Passphrase

#### Step 4: Export Private Key (Required for Bot Trading)

**For MetaMask:**
1. Open MetaMask extension
2. Click the three dots menu → **"Account Details"**
3. Click **"Show Private Key"**
4. Enter your MetaMask password
5. Copy the 64-character hex string

**⚠️ SECURITY WARNING**: Never share your private key! Anyone with this key can steal all your funds.

#### Step 5: Configure Bot
Add to your `.env` file:
```env
POLYMARKET_API_URL=https://clob.polymarket.com
POLYMARKET_GAMMA_API_URL=https://gamma-api.polymarket.com
PRIVATE_KEY=your_64_character_private_key_no_0x_prefix
WALLET_ADDRESS=0xYourWalletAddress
POLYMARKET_API_KEY=your_api_key
POLYMARKET_API_SECRET=your_api_secret
POLYMARKET_PASSPHRASE=your_passphrase
```

### Polymarket Fees
| Fee Type | Amount |
|----------|--------|
| Trading Fee | **~0%** (most markets) |
| 15-min Crypto Markets | Small taker fee |
| Polymarket US | 0.01% taker fee |
| Gas Fees | ~$0.001-0.01 per tx |
| Deposit (Card) | ~3% |
| Deposit (Crypto) | Free |
| Withdrawal | Gas only (~$0.01) |

> **Note**: The bot uses 0.1% as a conservative fee estimate for Polymarket.

---

## 2. Kalshi Setup (US Regulated)

Kalshi is a CFTC-regulated prediction market exchange using USD.

### Requirements
- **US residency or citizenship** (required)
- Valid government-issued ID
- US bank account
- Must be 18+ years old

### Step-by-Step Setup

#### Step 1: Create Account
1. Go to [kalshi.com](https://kalshi.com)
2. Click **"Get Started"** or **"Sign Up"**
3. Enter your email address
4. Create a strong password
5. Verify your email

#### Step 2: Complete KYC Verification
1. Log in and click **"Verify Identity"**
2. Enter personal information:
   - Full legal name
   - Date of birth
   - Social Security Number (last 4 digits or full)
   - Current address
3. Upload government ID:
   - Driver's license, OR
   - Passport, OR
   - State ID
4. Take a selfie for facial verification
5. Wait for approval (usually 1-2 business days)

#### Step 3: Fund Your Account
1. Go to **Account** → **"Deposit"**
2. Click **"Link Bank Account"**
3. Connect via Plaid (secure bank linking)
4. Choose deposit amount
5. Confirm ACH transfer

**Funding Times:**
| Method | Time | Fee |
|--------|------|-----|
| ACH Transfer | 1-3 business days | Free |
| Wire Transfer | Same day | $25 |

#### Step 4: Generate API Keys
1. Go to **Account Settings** → **"API"**
2. Click **"Generate API Key"**
3. Set permissions:
   - ✅ Read (for market data)
   - ✅ Trade (for executing trades)
4. Copy and save:
   - API Key
   - API Secret

#### Step 5: Configure Bot
Add to your `.env` file:
```env
KALSHI_API_KEY=your_kalshi_api_key
KALSHI_API_SECRET=your_kalshi_api_secret
```

### Kalshi Fees
| Fee Type | Amount |
|----------|--------|
| Trading Fee | **0.07 × P × (1-P)** |
| Max Fee (at 50¢) | ~1.75% |
| Average Fee | ~1.2% |
| Deposit (ACH) | Free |
| Deposit (Wire) | $25 |
| Deposit (Card) | ~2.9% + $0.30 |
| Withdrawal | $2 |

> **Fee Formula**: `0.07 × Price × (1-Price)`. Fees are highest at 50¢ and lowest near 0¢ or 99¢.

### Kalshi Trading Limits
- Position limits vary by market category
- Daily deposit limits based on verification level
- Minimum trade: $1
- Maximum varies by market

---

## 3. Myriad Setup (Crypto-Based)

Myriad is a decentralized prediction market on the Abstract blockchain using USDC.

### Requirements
- Crypto wallet (MetaMask or similar EVM wallet)
- USDC on Abstract network
- No KYC required

### Step-by-Step Setup

#### Step 1: Create/Connect Wallet
1. Go to [myriad.markets](https://myriad.markets)
2. Click **"Connect Wallet"**
3. Choose MetaMask or WalletConnect
4. Approve the connection

#### Step 2: Fund Your Account

**Bridge USDC to Abstract:**
1. Get USDC on Ethereum mainnet
2. Use [Abstract Bridge](https://bridge.abs.xyz) to bridge to Abstract
3. Or buy USDC directly on Abstract via supported DEXs

**IMPORTANT**: Myriad uses **USDC.e** on Abstract chain

#### Step 3: Start Trading
1. Browse markets at [myriad.markets/markets](https://myriad.markets/markets)
2. Click on a market to view outcomes
3. Enter amount and confirm transaction

#### Step 4: API Access
- No API keys required
- This bot fetches public market data from the website

#### Step 5: Configure Bot
```env
# No API keys needed - data fetched from public website
# Myriad is used for price comparison
```

### Myriad Fees
| Fee Type | Amount |
|----------|--------|
| Trading Fee | ~3% on buys/sells |
| Development Fee | 1% |
| **Total Fee** | **~4%** |
| Gas Fees | ~$0.01 per tx (Abstract L2) |
| Deposit | Bridge fees only |

> **Note**: The bot automatically accounts for these fees when calculating arbitrage profits.

### Myriad Features
- AMM-based pricing (always liquid)
- Multi-chain: Abstract, Linea, Celo
- Points markets for practice (free)
- USDC markets for real trading

---

# Bot Configuration

## Create Your Configuration File

```bash
# Navigate to bot directory
cd /home/git/polymarket-arbitrage-bot

# Copy example configuration
cp .env.example .env

# Edit with your credentials
nano .env
```

## Essential Settings

```env
# ===========================================
# TRADING MODE
# ===========================================
# Keep 'true' until ready for real trading!
DRY_RUN=true

# ===========================================
# RISK SETTINGS
# ===========================================
# Minimum profit to execute trade (dollars)
MIN_PROFIT_THRESHOLD=0.02

# Maximum position size per trade (dollars)
MAX_POSITION_SIZE=100

# ===========================================
# CROSS-PLATFORM SETTINGS
# ===========================================
# Minimum price difference to flag (2% = 0.02)
MIN_PRICE_DISCREPANCY=0.02

# Match confidence threshold (50% = 0.5)
MIN_MATCH_CONFIDENCE=0.5

# Which platforms to scan
ENABLED_PLATFORMS=polymarket,kalshi,myriad
```

## Running the Bot

| Command | Description |
|---------|-------------|
| `npm run paper` | Paper trading (Polymarket only) |
| `npm run cross` | Single cross-platform scan |
| `npm run cross:continuous` | Continuous monitoring |
| `npm run dev` | Development mode |
| `npm run build` | Build for production |
| `npm start` | Run production build |

---

# Understanding the Output

## Arbitrage Opportunities
```
🎯 ARBITRAGE OPPORTUNITIES: 5
1. [kalshi vs myriad]
   Which party will win the 2028 Presidential Election?
   Buy YES on kalshi @ 0.470, Buy NO on myriad @ 0.040
   Profit: $0.4900 | Confidence: 68%
```

| Field | Meaning |
|-------|---------|
| Profit | Guaranteed profit per $1 wagered |
| Confidence | How certain markets are equivalent |

## Price Discrepancies
```
📊 PRICE DISCREPANCIES: 100
1. polymarket vs myriad: 15.2% diff
   Will Trump win 2028?
   polymarket YES @ 0.45 vs myriad YES @ 0.52
```

- Not guaranteed profit
- Signals potential mispricing
- Higher confidence = likely same market

---

# Infrastructure & Latency

## API Endpoints

| Platform | API URL |
|----------|---------|
| Polymarket CLOB | `https://clob.polymarket.com` |
| Polymarket Gamma | `https://gamma-api.polymarket.com` |
| Kalshi | `https://api.elections.kalshi.com` |
| Myriad | `https://myriad.markets` (web scraping) |

## Current Server Latency
Running from Hetzner Germany:
- Polymarket: ~50-70ms
- Kalshi: ~80-100ms
- Myriad: ~100-150ms (web scraping)

## Recommended Hosting

| Location | Latency | Cost/Month |
|----------|---------|------------|
| AWS US-East-1 | 20-40ms | $50-100 |
| AWS US-East-2 | 20-40ms | $50-100 |
| DigitalOcean NYC | 30-50ms | $20-50 |
| Hetzner Germany | 50-100ms | $5-20 |

---

# Risk Warnings

## Financial Risks
- **Market Risk**: Prices can move before trades execute
- **Execution Risk**: One leg may fail while other succeeds
- **Liquidity Risk**: May not exit at desired prices
- **Platform Risk**: Exchanges can have outages

## Technical Risks
- **Latency**: Professional traders have <5ms; we have 50-70ms
- **Matching Errors**: Similar markets may have different resolution criteria
- **API Changes**: Platforms can change APIs without notice

## Legal Considerations
- **Kalshi**: US residents + 140 countries (expanded Oct 2025)
- **Myriad**: Decentralized, check local crypto/gambling laws
- **Polymarket**: Check local crypto/gambling laws

## Best Practices
1. ✅ Start with $50-100
2. ✅ Use paper trading extensively first
3. ✅ Never invest more than you can lose
4. ✅ Monitor actively - don't run unattended
5. ✅ Keep API keys secure

---

# Troubleshooting

| Error | Solution |
|-------|----------|
| "PRIVATE_KEY required" | Add key to .env file |
| "Kalshi API error" | Check API key/secret |
| "0 markets found" | Check internet; try LOG_LEVEL=debug |
| Many false positives | Increase MIN_MATCH_CONFIDENCE |

---

# Disclaimer

**This software is for educational purposes only.**

Trading prediction markets involves substantial risk of loss. Past performance does not guarantee future results. The authors are not responsible for any financial losses incurred while using this software.

Always:
- Do your own research
- Start with small amounts
- Understand all risks
- Consult a financial advisor
- Comply with local laws

---

# Resources

- [Polymarket Docs](https://docs.polymarket.com)
- [Kalshi API](https://trading-api.readme.io)
- [Myriad Markets](https://myriad.markets)
