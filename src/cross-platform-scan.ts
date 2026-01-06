import { CrossPlatformArbitrage } from './strategies/cross-platform';
import { CrossPlatformOpportunity } from './types/platforms';
import { logger } from './utils/logger';
import * as fs from 'fs';
import * as path from 'path';

const LOG_FILE = path.join(__dirname, '..', 'opportunities.log');

/**
 * Log opportunities to file
 */
function logOpportunitiesToFile(opportunities: CrossPlatformOpportunity[], scanNumber: number): void {
  const timestamp = new Date().toISOString();
  const arbitrageOpps = opportunities.filter(o => o.type === 'arbitrage');
  const highConfidenceDisc = opportunities.filter(o => o.type === 'price_discrepancy' && o.confidence >= 0.7);

  // Only log if we find something interesting
  if (arbitrageOpps.length === 0 && highConfidenceDisc.length === 0) {
    return;
  }

  let logEntry = `\n${'='.repeat(80)}\n`;
  logEntry += `🚨 OPPORTUNITIES FOUND - Scan #${scanNumber} at ${timestamp}\n`;
  logEntry += `${'='.repeat(80)}\n`;

  if (arbitrageOpps.length > 0) {
    logEntry += `\n🎯 ARBITRAGE OPPORTUNITIES (${arbitrageOpps.length}):\n`;
    logEntry += `-`.repeat(60) + '\n';
    for (const opp of arbitrageOpps) {
      logEntry += `  Market 1: [${opp.market1.platform}] ${opp.market1.question}\n`;
      logEntry += `  Market 2: [${opp.market2.platform}] ${opp.market2.question}\n`;
      logEntry += `  Strategy: ${opp.description}\n`;
      logEntry += `  NET PROFIT: $${opp.potentialProfit.toFixed(4)} (${opp.profitPct.toFixed(2)}%)\n`;
      logEntry += `  Confidence: ${(opp.confidence * 100).toFixed(0)}%\n`;
      logEntry += `  URLs:\n`;
      logEntry += `    - ${opp.market1.url}\n`;
      logEntry += `    - ${opp.market2.url}\n`;
      logEntry += '\n';
    }
  }

  if (highConfidenceDisc.length > 0) {
    logEntry += `\n📊 HIGH-CONFIDENCE DISCREPANCIES (${highConfidenceDisc.length}):\n`;
    logEntry += `-`.repeat(60) + '\n';
    for (const opp of highConfidenceDisc.slice(0, 10)) { // Top 10
      logEntry += `  [${opp.market1.platform} vs ${opp.market2.platform}] ${opp.priceDiffPct.toFixed(1)}% diff\n`;
      logEntry += `  ${opp.market1.question.substring(0, 70)}...\n`;
      logEntry += `  ${opp.description}\n`;
      logEntry += `  Confidence: ${(opp.confidence * 100).toFixed(0)}%\n`;
      logEntry += '\n';
    }
  }

  // Append to log file
  fs.appendFileSync(LOG_FILE, logEntry);
  console.log(`\n📝 Logged ${arbitrageOpps.length} arbitrage + ${highConfidenceDisc.length} high-confidence opportunities to ${LOG_FILE}`);
}

async function runCrossPlatformScan(): Promise<CrossPlatformOpportunity[]> {
  console.log('='.repeat(70));
  console.log('CROSS-PLATFORM ARBITRAGE SCANNER');
  console.log('='.repeat(70));
  console.log(`Started at: ${new Date().toISOString()}`);
  console.log('');
  console.log('Platforms: Polymarket, Kalshi, Myriad');
  console.log('');

  const scanner = new CrossPlatformArbitrage({
    minPriceDiscrepancy: 0.02,  // 2% minimum difference
    minConfidence: 0.5,          // 50% match confidence
    platforms: ['polymarket', 'kalshi', 'myriad'],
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

    // Group by platform pair for variety
    const byPlatformPair: Record<string, typeof discrepancyOpps> = {};
    for (const opp of discrepancyOpps) {
      const key = `${opp.market1.platform} vs ${opp.market2.platform}`;
      if (!byPlatformPair[key]) byPlatformPair[key] = [];
      byPlatformPair[key].push(opp);
    }

    // Show results by platform pair
    for (const [pair, opps] of Object.entries(byPlatformPair)) {
      console.log(`\n📌 ${pair.toUpperCase()}: ${opps.length} discrepancies`);

      // Show top 10 with variety (skip similar questions)
      const seenQuestions = new Set<string>();
      let shown = 0;
      for (const opp of opps) {
        const shortQ = opp.market1.question.substring(0, 30).toLowerCase();
        if (seenQuestions.has(shortQ)) continue;
        seenQuestions.add(shortQ);

        if (shown >= 10) break;
        shown++;

        console.log(`  ${shown}. ${opp.priceDiffPct.toFixed(1)}% diff | Confidence: ${(opp.confidence * 100).toFixed(0)}%`);
        console.log(`     ${opp.market1.question.substring(0, 60)}...`);
        console.log(`     ${opp.description}`);
      }
    }

    // Summary by category
    const byCategory: Record<string, number> = {};
    for (const opp of discrepancyOpps) {
      const cat = opp.market1.category || 'other';
      byCategory[cat] = (byCategory[cat] || 0) + 1;
    }
    console.log('\n📊 BY CATEGORY:');
    for (const [cat, count] of Object.entries(byCategory).sort((a, b) => b[1] - a[1])) {
      console.log(`   ${cat}: ${count}`);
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
  return opportunities;
}

// Continuous mode
async function runContinuous(intervalMs: number = 60000): Promise<void> {
  console.log('Starting continuous cross-platform scan...');
  console.log(`Scan interval: ${intervalMs / 1000}s`);
  console.log(`Logging opportunities to: ${LOG_FILE}`);
  console.log('Press Ctrl+C to stop');
  console.log('');

  // Initialize log file
  fs.appendFileSync(LOG_FILE, `\n\n${'#'.repeat(80)}\n`);
  fs.appendFileSync(LOG_FILE, `# CONTINUOUS SCAN STARTED: ${new Date().toISOString()}\n`);
  fs.appendFileSync(LOG_FILE, `# Interval: ${intervalMs / 1000}s\n`);
  fs.appendFileSync(LOG_FILE, `${'#'.repeat(80)}\n`);

  let scanCount = 0;

  while (true) {
    scanCount++;
    console.log(`\n${'='.repeat(70)}`);
    console.log(`SCAN #${scanCount} - ${new Date().toISOString()}`);
    console.log('='.repeat(70));

    try {
      const opportunities = await runCrossPlatformScan();

      // Log any interesting opportunities to file
      logOpportunitiesToFile(opportunities, scanCount);
    } catch (error: any) {
      console.error(`Scan #${scanCount} failed:`, error.message);
      fs.appendFileSync(LOG_FILE, `\n❌ Scan #${scanCount} FAILED at ${new Date().toISOString()}: ${error.message}\n`);
    }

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
