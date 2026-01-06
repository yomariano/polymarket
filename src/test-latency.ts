import axios from 'axios';
import { config } from './config';

async function testLatency() {
  console.log('='.repeat(60));
  console.log('Polymarket Latency Test');
  console.log('='.repeat(60));
  console.log('');

  // Test CLOB API latency
  console.log('Testing CLOB API (clob.polymarket.com)...');
  const clobLatencies: number[] = [];

  for (let i = 0; i < 10; i++) {
    const start = Date.now();
    try {
      await axios.get('https://clob.polymarket.com/time', { timeout: 5000 });
      const latency = Date.now() - start;
      clobLatencies.push(latency);
      console.log(`  Request ${i + 1}: ${latency}ms`);
    } catch (error) {
      console.log(`  Request ${i + 1}: FAILED`);
    }
    await sleep(100);
  }

  if (clobLatencies.length > 0) {
    const avg = clobLatencies.reduce((a, b) => a + b, 0) / clobLatencies.length;
    const min = Math.min(...clobLatencies);
    const max = Math.max(...clobLatencies);
    console.log('');
    console.log(`CLOB API Results:`);
    console.log(`  Average: ${avg.toFixed(1)}ms`);
    console.log(`  Min: ${min}ms`);
    console.log(`  Max: ${max}ms`);
  }

  console.log('');
  console.log('Testing Gamma API (gamma-api.polymarket.com)...');
  const gammaLatencies: number[] = [];

  for (let i = 0; i < 5; i++) {
    const start = Date.now();
    try {
      await axios.get('https://gamma-api.polymarket.com/markets?limit=1', { timeout: 5000 });
      const latency = Date.now() - start;
      gammaLatencies.push(latency);
      console.log(`  Request ${i + 1}: ${latency}ms`);
    } catch (error) {
      console.log(`  Request ${i + 1}: FAILED`);
    }
    await sleep(100);
  }

  if (gammaLatencies.length > 0) {
    const avg = gammaLatencies.reduce((a, b) => a + b, 0) / gammaLatencies.length;
    const min = Math.min(...gammaLatencies);
    const max = Math.max(...gammaLatencies);
    console.log('');
    console.log(`Gamma API Results:`);
    console.log(`  Average: ${avg.toFixed(1)}ms`);
    console.log(`  Min: ${min}ms`);
    console.log(`  Max: ${max}ms`);
  }

  // Test order book endpoint
  console.log('');
  console.log('Testing Order Book API...');

  // First get a market to test with
  try {
    const marketsRes = await axios.get('https://gamma-api.polymarket.com/markets?limit=5&active=true&closed=false');
    const markets = marketsRes.data;

    if (markets.length > 0 && markets[0].tokens?.length > 0) {
      const tokenId = markets[0].tokens[0].token_id;
      console.log(`  Testing with token: ${tokenId.substring(0, 20)}...`);

      const bookLatencies: number[] = [];
      for (let i = 0; i < 5; i++) {
        const start = Date.now();
        try {
          await axios.get(`https://clob.polymarket.com/book?token_id=${tokenId}`, { timeout: 5000 });
          const latency = Date.now() - start;
          bookLatencies.push(latency);
          console.log(`  Request ${i + 1}: ${latency}ms`);
        } catch (error: any) {
          console.log(`  Request ${i + 1}: FAILED - ${error.message}`);
        }
        await sleep(200);
      }

      if (bookLatencies.length > 0) {
        const avg = bookLatencies.reduce((a, b) => a + b, 0) / bookLatencies.length;
        console.log('');
        console.log(`Order Book API Results:`);
        console.log(`  Average: ${avg.toFixed(1)}ms`);
      }
    }
  } catch (error: any) {
    console.log(`  Failed to get test market: ${error.message}`);
  }

  // Quick scan of a few markets
  console.log('');
  console.log('='.repeat(60));
  console.log('Quick Market Scan (10 markets)');
  console.log('='.repeat(60));

  try {
    const marketsRes = await axios.get('https://gamma-api.polymarket.com/markets?limit=10&active=true&closed=false');
    const markets = marketsRes.data;

    console.log(`Found ${markets.length} active markets`);
    console.log('');

    let opportunitiesFound = 0;

    for (const market of markets) {
      if (!market.tokens || market.tokens.length !== 2) continue;

      const token1 = market.tokens[0];
      const token2 = market.tokens[1];

      // Get prices from market data
      const price1 = parseFloat(token1.price) || 0;
      const price2 = parseFloat(token2.price) || 0;
      const totalPrice = price1 + price2;

      console.log(`Market: ${market.question?.substring(0, 50)}...`);
      console.log(`  ${token1.outcome}: $${price1.toFixed(3)} | ${token2.outcome}: $${price2.toFixed(3)}`);
      console.log(`  Sum: $${totalPrice.toFixed(4)}`);

      if (totalPrice < 0.99) {
        console.log(`  >>> POTENTIAL ARBITRAGE: Buy both for $${totalPrice.toFixed(4)}, get $1 <<<`);
        console.log(`  >>> Profit: $${(1 - totalPrice).toFixed(4)} (${((1 - totalPrice) / totalPrice * 100).toFixed(2)}%)`);
        opportunitiesFound++;
      } else if (totalPrice > 1.01) {
        console.log(`  >>> POTENTIAL ARBITRAGE: Prices sum to $${totalPrice.toFixed(4)} > $1 <<<`);
        opportunitiesFound++;
      }
      console.log('');
    }

    console.log('='.repeat(60));
    console.log(`Scan complete. Potential opportunities: ${opportunitiesFound}`);
    console.log('='.repeat(60));

  } catch (error: any) {
    console.log(`Market scan failed: ${error.message}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

testLatency().catch(console.error);
