import { NormalizedMarket, MarketMatch } from '../types/platforms';
import { logger } from '../utils/logger';

interface MatchConfig {
  minConfidence: number;
  categoryWeight: number;
  keywordWeight: number;
  dateWeight: number;
}

const DEFAULT_CONFIG: MatchConfig = {
  minConfidence: 0.5,
  categoryWeight: 0.2,
  keywordWeight: 0.6,
  dateWeight: 0.2,
};

// Keywords that strongly indicate market similarity
const STRONG_KEYWORDS = [
  // Politics
  'trump', 'biden', 'president', 'presidential', 'election', '2024', '2025', '2026',
  'senate', 'house', 'congress', 'governor', 'republican', 'democrat',
  // Economics
  'fed', 'federal reserve', 'interest rate', 'inflation', 'cpi', 'gdp', 'unemployment',
  'recession', 'rate cut', 'rate hike',
  // Sports
  'super bowl', 'nba', 'nfl', 'mlb', 'world series', 'championship', 'playoffs',
  // Crypto
  'bitcoin', 'ethereum', 'btc', 'eth', 'crypto',
  // Specific events
  'oscar', 'grammy', 'emmy', 'academy award',
];

// Words to ignore when matching
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
  'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might',
  'this', 'that', 'these', 'those', 'it', 'its', 'by', 'with', 'from',
  'market', 'resolve', 'yes', 'no', 'if', 'when', 'what', 'how', 'who',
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

    for (const m1 of markets1) {
      for (const m2 of markets2) {
        // Skip same platform
        if (m1.platform === m2.platform) continue;

        const match = this.calculateMatch(m1, m2);
        if (match.confidence >= this.config.minConfidence) {
          matches.push(match);
        }
      }
    }

    // Sort by confidence descending
    matches.sort((a, b) => b.confidence - a.confidence);

    return matches;
  }

  /**
   * Calculate match confidence between two markets
   */
  calculateMatch(m1: NormalizedMarket, m2: NormalizedMarket): MarketMatch {
    let confidence = 0;
    const matchedKeywords: string[] = [];

    // Category match
    if (m1.category === m2.category && m1.category !== 'other') {
      confidence += this.config.categoryWeight;
    }

    // Keyword matching
    const keywords1 = this.extractKeywords(m1.question);
    const keywords2 = this.extractKeywords(m2.question);

    const commonKeywords = keywords1.filter(k => keywords2.includes(k));
    const strongMatches = commonKeywords.filter(k =>
      STRONG_KEYWORDS.some(sk => k.includes(sk) || sk.includes(k))
    );

    if (commonKeywords.length > 0) {
      const keywordScore = Math.min(1, commonKeywords.length / 3) * this.config.keywordWeight;
      confidence += keywordScore;
      matchedKeywords.push(...commonKeywords);
    }

    // Strong keyword bonus
    if (strongMatches.length > 0) {
      confidence += 0.1 * strongMatches.length;
    }

    // Date proximity (if both have end dates)
    if (m1.endDate && m2.endDate) {
      const daysDiff = Math.abs(m1.endDate.getTime() - m2.endDate.getTime()) / (1000 * 60 * 60 * 24);
      if (daysDiff <= 1) {
        confidence += this.config.dateWeight;
      } else if (daysDiff <= 7) {
        confidence += this.config.dateWeight * 0.5;
      }
    }

    // Semantic similarity (simple n-gram overlap)
    const ngramScore = this.calculateNgramSimilarity(m1.question, m2.question);
    confidence += ngramScore * 0.2;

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
   * Extract meaningful keywords from text
   */
  private extractKeywords(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(word => word.length > 2 && !STOP_WORDS.has(word));
  }

  /**
   * Calculate n-gram similarity (bigrams)
   */
  private calculateNgramSimilarity(text1: string, text2: string): number {
    const ngrams1 = this.getNgrams(text1.toLowerCase(), 2);
    const ngrams2 = this.getNgrams(text2.toLowerCase(), 2);

    if (ngrams1.size === 0 || ngrams2.size === 0) return 0;

    let common = 0;
    ngrams1.forEach(ng => {
      if (ngrams2.has(ng)) common++;
    });

    const union = new Set([...ngrams1, ...ngrams2]).size;
    return common / union; // Jaccard similarity
  }

  private getNgrams(text: string, n: number): Set<string> {
    const words = text.replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 0);
    const ngrams = new Set<string>();

    for (let i = 0; i <= words.length - n; i++) {
      ngrams.add(words.slice(i, i + n).join(' '));
    }

    return ngrams;
  }

  /**
   * Log match details for debugging
   */
  logMatch(match: MarketMatch): void {
    logger.info('Market Match Found:', {
      platform1: match.market1.platform,
      platform2: match.market2.platform,
      confidence: `${(match.confidence * 100).toFixed(1)}%`,
      keywords: match.matchedKeywords.join(', '),
    });
    logger.info(`  ${match.market1.platform}: ${match.market1.question.substring(0, 60)}...`);
    logger.info(`  ${match.market2.platform}: ${match.market2.question.substring(0, 60)}...`);
  }
}
