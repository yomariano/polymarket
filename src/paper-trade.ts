import axios from 'axios';

interface Token {
  token_id: string;
  outcome: string;
  price: number;
}

interface Market {
  condition_id: string;
  question: string;
  tokens: Token[];
  enable_order_book: boolean;
  accepting_orders: boolean;
  closed: boolean;
}

interface Opportunity {
  market: string;
  type: string;
  profit: number;
  profitPct: number;
  details: string;
}

const CLOB_API = 'https://clob.polymarket.com';

async function getActiveMarkets(): Promise<Market[]> {
  // Use sampling-markets which returns active markets with tokens
  const response = await axios.get(`${CLOB_API}/sampling-markets`, {
    params: { limit: 100 },
    timeout: 15000,
  });
  return response.data.data || response.data;
}

async function getOrderBook(tokenId: string): Promise<{ bids: any[]; asks: any[] } | null> {
  try {
    const response = await axios.get(`${CLOB_API}/book`, {
      params: { token_id: tokenId },
      timeout: 5000,
    });
    return response.data;
  } catch (error: any) {
    return null;
  }
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function scanForArbitrage(): Promise<void> {
  console.log('='.repeat(70));
  console.log('POLYMARKET PAPER TRADING SCAN');
  console.log('='.repeat(70));
  console.log(`Started at: ${new Date().toISOString()}`);
  console.log('');

  // Get markets
  console.log('Fetching active markets from sampling endpoint...');
  let markets: Market[];
  try {
    markets = await getActiveMarkets();
    console.log(`Found ${markets.length} active markets`);
  } catch (error: any) {
    console.log(`Failed to fetch markets: ${error.message}`);
    return;
  }

  // Debug first market
  if (markets.length > 0) {
    console.log('');
    console.log('Sample market:');
    const sample = markets[0];
    console.log(`  Question: ${sample.question?.substring(0, 60)}...`);
    console.log(`  Tokens: ${sample.tokens?.length || 0}`);
    if (sample.tokens?.[0]) {
      console.log(`  Token 1: ${sample.tokens[0].outcome}`);
    }
  }
  console.log('');

  // Filter to binary markets
  const binaryMarkets = markets.filter(m => m.tokens?.length === 2);
  console.log(`Binary markets: ${binaryMarkets.length}`);
  console.log('');

  const opportunities: Opportunity[] = [];
  let scanned = 0;
  let booksRetrieved = 0;
  let withLiquidity = 0;

  const marketsToScan = binaryMarkets.slice(0, 30);
  console.log(`Scanning order books for ${marketsToScan.length} markets...`);
  console.log('-'.repeat(70));

  for (const market of marketsToScan) {
    scanned++;
    process.stdout.write(`\rProgress: ${scanned}/${marketsToScan.length} | Books: ${booksRetrieved} | With liquidity: ${withLiquidity}`);

    try {
      const token1 = market.tokens[0];
      const token2 = market.tokens[1];

      if (!token1?.token_id || !token2?.token_id) continue;

      // Get order books in parallel
      const [book1, book2] = await Promise.all([
        getOrderBook(token1.token_id),
        getOrderBook(token2.token_id),
      ]);

      if (!book1 || !book2) continue;
      booksRetrieved++;

      // Get best prices
      const bestAsk1 = book1.asks?.[0] ? parseFloat(book1.asks[0].price) : null;
      const bestAsk2 = book2.asks?.[0] ? parseFloat(book2.asks[0].price) : null;
      const bestBid1 = book1.bids?.[0] ? parseFloat(book1.bids[0].price) : null;
      const bestBid2 = book2.bids?.[0] ? parseFloat(book2.bids[0].price) : null;

      // Skip if no asks (no liquidity)
      if (bestAsk1 === null || bestAsk2 === null) continue;
      withLiquidity++;

      // Check for buy-both arbitrage (YES + NO asks < $1)
      const totalAskCost = bestAsk1 + bestAsk2;
      if (totalAskCost < 0.995 && totalAskCost > 0.5) {
        const profit = 1 - totalAskCost;
        opportunities.push({
          market: market.question,
          type: 'BUY_BOTH',
          profit,
          profitPct: (profit / totalAskCost) * 100,
          details: `Buy ${token1.outcome} @ ${bestAsk1.toFixed(3)} + ${token2.outcome} @ ${bestAsk2.toFixed(3)} = ${totalAskCost.toFixed(4)}`,
        });
      }

      // Check for sell-both arbitrage (YES + NO bids > $1)
      if (bestBid1 !== null && bestBid2 !== null) {
        const totalBidValue = bestBid1 + bestBid2;
        if (totalBidValue > 1.005) {
          const profit = totalBidValue - 1;
          opportunities.push({
            market: market.question,
            type: 'SELL_BOTH',
            profit,
            profitPct: profit * 100,
            details: `Sell ${token1.outcome} @ ${bestBid1.toFixed(3)} + ${token2.outcome} @ ${bestBid2.toFixed(3)} = ${totalBidValue.toFixed(4)}`,
          });
        }
      }

      // Log market prices for visibility
      const spread1 = bestAsk1 - (bestBid1 || 0);
      const spread2 = bestAsk2 - (bestBid2 || 0);
      const totalMid = ((bestBid1 || bestAsk1) + bestAsk1) / 2 + ((bestBid2 || bestAsk2) + bestAsk2) / 2;

      // Show interesting markets (wide spreads or mispricing)
      if (spread1 > 0.05 || spread2 > 0.05 || Math.abs(totalAskCost - 1) > 0.01) {
        console.log('');
        console.log(`  ${market.question.substring(0, 55)}...`);
        console.log(`    ${token1.outcome}: bid=${bestBid1?.toFixed(3) || 'N/A'} ask=${bestAsk1.toFixed(3)} spread=${spread1.toFixed(3)}`);
        console.log(`    ${token2.outcome}: bid=${bestBid2?.toFixed(3) || 'N/A'} ask=${bestAsk2.toFixed(3)} spread=${spread2.toFixed(3)}`);
        console.log(`    Total ask cost: $${totalAskCost.toFixed(4)} (${totalAskCost < 1 ? 'OPPORTUNITY!' : 'normal'})`);
      }

      await sleep(100); // Rate limiting
    } catch (error) {
      // Skip
    }
  }

  console.log('\n\n');
  console.log('='.repeat(70));
  console.log('SCAN RESULTS');
  console.log('='.repeat(70));
  console.log('');

  if (opportunities.length === 0) {
    console.log('No arbitrage opportunities found.');
    console.log('');
    console.log('This is normal - Polymarket has professional market makers');
    console.log('who capture opportunities within milliseconds.');
    console.log('');
    console.log('From this server (50-70ms latency), we cannot compete with');
    console.log('bots that have <5ms latency from colocated servers.');
  } else {
    console.log(`Found ${opportunities.length} potential opportunities:`);
    console.log('');

    opportunities.sort((a, b) => b.profit - a.profit);

    opportunities.forEach((opp, i) => {
      console.log(`${i + 1}. [${opp.type}] ${opp.market.substring(0, 55)}...`);
      console.log(`   ${opp.details}`);
      console.log(`   Potential Profit: $${opp.profit.toFixed(4)} (${opp.profitPct.toFixed(2)}%)`);
      console.log('');
    });
  }

  // Summary
  console.log('='.repeat(70));
  console.log('SUMMARY');
  console.log('='.repeat(70));
  console.log(`Markets scanned: ${scanned}`);
  console.log(`Order books retrieved: ${booksRetrieved}`);
  console.log(`Markets with liquidity: ${withLiquidity}`);
  console.log(`Opportunities found: ${opportunities.length}`);
  console.log(`Completed at: ${new Date().toISOString()}`);
  console.log('');
  console.log('PAPER TRADING MODE - No real trades executed');
  console.log('='.repeat(70));
}

// Run
scanForArbitrage().catch(error => {
  console.error('Scan failed:', error.message);
  process.exit(1);
});
