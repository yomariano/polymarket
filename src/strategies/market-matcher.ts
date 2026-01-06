import { NormalizedMarket, MarketMatch } from '../types/platforms';
import { logger } from '../utils/logger';

interface MatchConfig {
  minConfidence: number;
  categoryWeight: number;
  keywordWeight: number;
  dateWeight: number;
  requireCategoryMatch: boolean;
  minCommonKeywords: number;
  filterParlays: boolean;
  filterNoLiquidity: boolean;
}

const DEFAULT_CONFIG: MatchConfig = {
  minConfidence: 0.5,
  categoryWeight: 0.3,
  keywordWeight: 0.5,
  dateWeight: 0.2,
  requireCategoryMatch: false,  // Categories may differ across platforms
  minCommonKeywords: 2,
  filterParlays: true,
  filterNoLiquidity: false,  // Some platforms may not have liquidity data
};

// Keywords that strongly indicate specific market types
const POLITICAL_KEYWORDS = [
  'trump', 'biden', 'president', 'presidential', 'election', 'senate', 'house',
  'congress', 'governor', 'republican', 'democrat', 'gop', 'dnc', 'primary',
  'nominee', 'electoral', 'vote', 'ballot', 'impeach', 'cabinet', 'secretary',
];

const ECONOMIC_KEYWORDS = [
  'fed', 'federal reserve', 'interest rate', 'inflation', 'cpi', 'gdp',
  'unemployment', 'recession', 'rate cut', 'rate hike', 'fomc', 'powell',
  'treasury', 'yield', 'bond', 'stock', 'nasdaq', 'dow', 's&p',
];

const CRYPTO_KEYWORDS = [
  'bitcoin', 'btc', 'ethereum', 'eth', 'crypto', 'token', 'blockchain',
  'solana', 'sol', 'dogecoin', 'doge', 'ripple', 'xrp',
];

// Keywords that indicate parlays/multi-leg bets (EXCLUDE these)
const PARLAY_INDICATORS = [
  'yes ', 'no ', // Multiple yes/no in title indicates parlay
  ',yes', ',no',
  'and ', ' & ',
  'parlay', 'combo', 'multi',
];

// Sports player names and teams to detect prop bets
const SPORTS_PROP_INDICATORS = [
  // Position indicators (specific to sports)
  'qb', 'rb', 'wr', 'te', 'dst', 'd/st',
  // Stat types (sports-specific)
  'rushing', 'passing yards', 'receiving', 'touchdown', 'rushing yards',
  'rebounds', 'assists', 'steals', 'blocks', '3pt', 'three pointer',
  // Very specific prop patterns
  'o/u', 'fantasy',
];

// Words to ignore when matching
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
  'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might',
  'this', 'that', 'these', 'those', 'it', 'its', 'by', 'with', 'from',
  'market', 'resolve', 'yes', 'no', 'if', 'when', 'what', 'how', 'who',
  'win', 'won', 'winning', 'winner', 'lose', 'lost', 'will', 'before',
]);

export class MarketMatcher {
  private config: MatchConfig;

  constructor(config: Partial<MatchConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Find matching markets across platforms
   */
  findMatches(
    markets1: NormalizedMarket[],
    markets2: NormalizedMarket[]
  ): MarketMatch[] {
    const matches: MarketMatch[] = [];

    // Pre-filter markets
    const filtered1 = this.filterMarkets(markets1);
    const filtered2 = this.filterMarkets(markets2);

    logger.info(`Filtered markets: ${markets1.length} -> ${filtered1.length}, ${markets2.length} -> ${filtered2.length}`);

    // Log category distribution
    const cats1 = new Map<string, number>();
    const cats2 = new Map<string, number>();
    filtered1.forEach(m => cats1.set(m.category, (cats1.get(m.category) || 0) + 1));
    filtered2.forEach(m => cats2.set(m.category, (cats2.get(m.category) || 0) + 1));
    logger.info(`  Categories 1: ${JSON.stringify(Object.fromEntries(cats1))}`);
    logger.info(`  Categories 2: ${JSON.stringify(Object.fromEntries(cats2))}`);

    for (const m1 of filtered1) {
      for (const m2 of filtered2) {
        // Skip same platform
        if (m1.platform === m2.platform) continue;

        // Quick category check
        if (this.config.requireCategoryMatch && m1.category !== m2.category) continue;

        const match = this.calculateMatch(m1, m2);
        if (match.confidence >= this.config.minConfidence) {
          matches.push(match);
        }
      }
    }

    // Sort by confidence descending and deduplicate
    matches.sort((a, b) => b.confidence - a.confidence);

    return this.deduplicateMatches(matches);
  }

  /**
   * Filter out invalid markets
   */
  private filterMarkets(markets: NormalizedMarket[]): NormalizedMarket[] {
    let parlayCount = 0;
    let propCount = 0;
    let liquidityCount = 0;

    // Log sample of markets to understand filtering
    if (markets.length > 0) {
      const sample = markets[0];
      logger.info(`  Sample ${sample.platform} market: "${sample.question?.substring(0, 50) || 'NO QUESTION'}..."`);
    }

    const filtered = markets.filter(m => {
      // Filter no liquidity
      if (this.config.filterNoLiquidity) {
        const hasLiquidity = m.outcomes.some(o =>
          o.yesAsk > 0.01 && o.yesAsk < 0.99 && o.yesBid > 0
        );
        if (!hasLiquidity) {
          liquidityCount++;
          return false;
        }
      }

      // Filter parlays
      if (this.config.filterParlays && this.isParlay(m.question)) {
        parlayCount++;
        return false;
      }

      // Filter player prop bets (too specific to match)
      if (this.isPlayerProp(m.question)) {
        propCount++;
        return false;
      }

      return true;
    });

    if (parlayCount > 0 || propCount > 0 || liquidityCount > 0) {
      logger.info(`  Filtered out: ${parlayCount} parlays, ${propCount} props, ${liquidityCount} no-liquidity`);
    }

    return filtered;
  }

  /**
   * Detect if a market is a parlay/multi-leg bet
   */
  private isParlay(question: string): boolean {
    const lower = question.toLowerCase();

    // Count how many "yes" or player names appear
    const yesCount = (lower.match(/yes /g) || []).length;
    if (yesCount > 1) return true;

    // Check for parlay indicators
    for (const indicator of PARLAY_INDICATORS) {
      if (lower.includes(indicator) && yesCount > 0) return true;
    }

    // Check for multiple commas (listing multiple conditions)
    const commaCount = (lower.match(/,/g) || []).length;
    if (commaCount > 2) return true;

    return false;
  }

  /**
   * Detect if a market is a player prop bet
   */
  private isPlayerProp(question: string): boolean {
    const lower = question.toLowerCase();

    // Check for stat-based props
    for (const indicator of SPORTS_PROP_INDICATORS) {
      if (lower.includes(indicator)) return true;
    }

    // Check for "Player Name: X+" pattern (common in props)
    if (/[a-z]+\s[a-z]+:\s*\d+\+?/i.test(question)) return true;

    return false;
  }

  /**
   * Calculate match confidence between two markets
   */
  calculateMatch(m1: NormalizedMarket, m2: NormalizedMarket): MarketMatch {
    let confidence = 0;
    const matchedKeywords: string[] = [];

    // Category match (required if configured)
    const categoryMatch = m1.category === m2.category && m1.category !== 'other';
    if (categoryMatch) {
      confidence += this.config.categoryWeight;
    }

    // Extract and compare keywords
    const keywords1 = this.extractKeywords(m1.question);
    const keywords2 = this.extractKeywords(m2.question);
    const commonKeywords = keywords1.filter(k => keywords2.includes(k));

    // Require minimum common keywords
    if (commonKeywords.length < this.config.minCommonKeywords) {
      return { market1: m1, market2: m2, confidence: 0, matchedKeywords: [] };
    }

    // Score based on keyword overlap
    const keywordOverlap = commonKeywords.length / Math.max(keywords1.length, keywords2.length);
    confidence += keywordOverlap * this.config.keywordWeight;
    matchedKeywords.push(...commonKeywords);

    // Bonus for matching specific category keywords
    const categoryKeywordBonus = this.getCategoryKeywordBonus(commonKeywords, m1.category);
    confidence += categoryKeywordBonus;

    // Date proximity bonus
    if (m1.endDate && m2.endDate) {
      const daysDiff = Math.abs(m1.endDate.getTime() - m2.endDate.getTime()) / (1000 * 60 * 60 * 24);
      if (daysDiff <= 1) {
        confidence += this.config.dateWeight;
      } else if (daysDiff <= 7) {
        confidence += this.config.dateWeight * 0.5;
      } else if (daysDiff <= 30) {
        confidence += this.config.dateWeight * 0.2;
      }
    }

    // Semantic similarity using trigrams
    const trigramScore = this.calculateTrigramSimilarity(m1.question, m2.question);
    confidence += trigramScore * 0.15;

    // Check for exact year match
    const years1: string[] = m1.question.match(/20\d{2}/g) || [];
    const years2: string[] = m2.question.match(/20\d{2}/g) || [];
    const commonYears = years1.filter(y => years2.includes(y));
    if (commonYears.length > 0) {
      confidence += 0.1;
    }

    // Cap confidence at 1
    confidence = Math.min(1, confidence);

    return {
      market1: m1,
      market2: m2,
      confidence,
      matchedKeywords,
    };
  }

  /**
   * Get bonus for matching category-specific keywords
   */
  private getCategoryKeywordBonus(keywords: string[], category: string): number {
    let relevantKeywords: string[];

    switch (category) {
      case 'politics':
        relevantKeywords = POLITICAL_KEYWORDS;
        break;
      case 'economics':
        relevantKeywords = ECONOMIC_KEYWORDS;
        break;
      case 'crypto':
        relevantKeywords = CRYPTO_KEYWORDS;
        break;
      default:
        return 0;
    }

    const matches = keywords.filter(k =>
      relevantKeywords.some(rk => k.includes(rk) || rk.includes(k))
    );

    return Math.min(0.2, matches.length * 0.05);
  }

  /**
   * Extract meaningful keywords from text
   */
  private extractKeywords(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(word => word.length > 2 && !STOP_WORDS.has(word))
      .filter((word, index, self) => self.indexOf(word) === index); // Unique
  }

  /**
   * Calculate trigram similarity
   */
  private calculateTrigramSimilarity(text1: string, text2: string): number {
    const trigrams1 = this.getTrigrams(text1.toLowerCase());
    const trigrams2 = this.getTrigrams(text2.toLowerCase());

    if (trigrams1.size === 0 || trigrams2.size === 0) return 0;

    let common = 0;
    trigrams1.forEach(tg => {
      if (trigrams2.has(tg)) common++;
    });

    const union = new Set([...trigrams1, ...trigrams2]).size;
    return common / union;
  }

  private getTrigrams(text: string): Set<string> {
    const clean = text.replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
    const trigrams = new Set<string>();

    for (let i = 0; i <= clean.length - 3; i++) {
      trigrams.add(clean.substring(i, i + 3));
    }

    return trigrams;
  }

  /**
   * Remove duplicate matches (same market pair)
   */
  private deduplicateMatches(matches: MarketMatch[]): MarketMatch[] {
    const seen = new Set<string>();
    return matches.filter(match => {
      const key = [match.market1.id, match.market2.id].sort().join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /**
   * Log match details for debugging
   */
  logMatch(match: MarketMatch): void {
    logger.info('Market Match Found:', {
      platform1: match.market1.platform,
      platform2: match.market2.platform,
      confidence: `${(match.confidence * 100).toFixed(1)}%`,
      keywords: match.matchedKeywords.slice(0, 5).join(', '),
    });
    logger.info(`  ${match.market1.platform}: ${match.market1.question.substring(0, 60)}...`);
    logger.info(`  ${match.market2.platform}: ${match.market2.question.substring(0, 60)}...`);
  }
}
