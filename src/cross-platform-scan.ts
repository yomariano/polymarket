import { CrossPlatformArbitrage } from './strategies/cross-platform';
import { CrossPlatformOpportunity } from './types/platforms';
import { logger } from './utils/logger';

async function runCrossPlatformScan(): Promise<void> {
  console.log('='.repeat(70));
  console.log('CROSS-PLATFORM ARBITRAGE SCANNER');
  console.log('='.repeat(70));
  console.log(`Started at: ${new Date().toISOString()}`);
  console.log('');
  console.log('Platforms: Polymarket, Kalshi, PredictIt');
  console.log('');

  const scanner = new CrossPlatformArbitrage({
    minPriceDiscrepancy: 0.02,  // 2% minimum difference
    minConfidence: 0.5,          // 50% match confidence
    platforms: ['polymarket', 'kalshi', 'predictit'],
  });

  console.log('Fetching markets from all platforms...');
  console.log('-'.repeat(70));

  const startTime = Date.now();
  let opportunities: CrossPlatformOpportunity[] = [];

  try {
    opportunities = await scanner.findOpportunities();
  } catch (error: any) {
    console.error('Error during scan:', error.message);
  }

  const scanTime = Date.now() - startTime;

  console.log('');
  console.log('='.repeat(70));
  console.log('SCAN RESULTS');
  console.log('='.repeat(70));
  console.log('');

  // Separate arbitrage from price discrepancies
  const arbitrageOpps = opportunities.filter(o => o.type === 'arbitrage');
  const discrepancyOpps = opportunities.filter(o => o.type === 'price_discrepancy');

  if (arbitrageOpps.length > 0) {
    console.log(`🎯 ARBITRAGE OPPORTUNITIES: ${arbitrageOpps.length}`);
    console.log('-'.repeat(70));
    arbitrageOpps.slice(0, 5).forEach((opp, i) => {
      console.log(`${i + 1}. [${opp.market1.platform} vs ${opp.market2.platform}]`);
      console.log(`   ${opp.market1.question.substring(0, 55)}...`);
      console.log(`   ${opp.description}`);
      console.log(`   Profit: $${opp.potentialProfit.toFixed(4)} | Confidence: ${(opp.confidence * 100).toFixed(0)}%`);
      console.log('');
    });
  } else {
    console.log('🎯 No pure arbitrage opportunities found');
  }

  console.log('');

  if (discrepancyOpps.length > 0) {
    console.log(`📊 PRICE DISCREPANCIES: ${discrepancyOpps.length}`);
    console.log('-'.repeat(70));

    // Group by price difference
    const significantDisc = discrepancyOpps.filter(o => o.priceDiffPct >= 5);
    const moderateDisc = discrepancyOpps.filter(o => o.priceDiffPct >= 2 && o.priceDiffPct < 5);

    if (significantDisc.length > 0) {
      console.log(`\nSignificant (>5% diff): ${significantDisc.length}`);
      significantDisc.slice(0, 5).forEach((opp, i) => {
        console.log(`  ${i + 1}. ${opp.market1.platform} vs ${opp.market2.platform}: ${opp.priceDiffPct.toFixed(1)}% diff`);
        console.log(`     ${opp.market1.question.substring(0, 50)}...`);
        console.log(`     ${opp.description}`);
        console.log(`     Match confidence: ${(opp.confidence * 100).toFixed(0)}%`);
        console.log('');
      });
    }

    if (moderateDisc.length > 0) {
      console.log(`\nModerate (2-5% diff): ${moderateDisc.length}`);
      moderateDisc.slice(0, 3).forEach((opp, i) => {
        console.log(`  ${i + 1}. ${opp.market1.platform} vs ${opp.market2.platform}: ${opp.priceDiffPct.toFixed(1)}% diff`);
        console.log(`     ${opp.market1.question.substring(0, 50)}...`);
      });
    }
  } else {
    console.log('📊 No significant price discrepancies found');
  }

  // Summary
  console.log('');
  console.log('='.repeat(70));
  console.log('SUMMARY');
  console.log('='.repeat(70));
  console.log(`Scan time: ${(scanTime / 1000).toFixed(1)}s`);
  console.log(`Total opportunities: ${opportunities.length}`);
  console.log(`  - Arbitrage: ${arbitrageOpps.length}`);
  console.log(`  - Price discrepancies: ${discrepancyOpps.length}`);
  console.log(`Completed at: ${new Date().toISOString()}`);
  console.log('');

  if (opportunities.length === 0) {
    console.log('NOTE: Cross-platform arbitrage is rare because:');
    console.log('  1. Markets may not match exactly (different resolution criteria)');
    console.log('  2. Professional traders actively arbitrage these markets');
    console.log('  3. Fee differences can eat into profits');
    console.log('  4. Settlement timing differences add risk');
    console.log('');
    console.log('However, price DISCREPANCIES are more common and can signal:');
    console.log('  - Different market sentiment across platforms');
    console.log('  - Information not yet priced in on one platform');
    console.log('  - Opportunities for patient capital');
  }

  console.log('='.repeat(70));
}

// Continuous mode
async function runContinuous(intervalMs: number = 60000): Promise<void> {
  console.log('Starting continuous cross-platform scan...');
  console.log(`Scan interval: ${intervalMs / 1000}s`);
  console.log('Press Ctrl+C to stop');
  console.log('');

  let scanCount = 0;

  while (true) {
    scanCount++;
    console.log(`\n${'='.repeat(70)}`);
    console.log(`SCAN #${scanCount} - ${new Date().toISOString()}`);
    console.log('='.repeat(70));

    await runCrossPlatformScan();

    console.log(`\nNext scan in ${intervalMs / 1000}s...`);
    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }
}

// Main
async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes('--continuous') || args.includes('-c')) {
    const interval = parseInt(args.find(a => a.startsWith('--interval='))?.split('=')[1] || '60000');
    await runContinuous(interval);
  } else {
    await runCrossPlatformScan();
  }
}

main().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});
