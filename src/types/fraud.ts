export type Channel = 'POS' | 'Online' | 'ATM' | 'Contactless';

export type CardTier = 'Standard' | 'Gold' | 'Platinum' | 'Corporate';

export type MerchantCategory =
  | 'Grocery'
  | 'Electronics'
  | 'Travel & Airlines'
  | 'Luxury Retail'
  | 'Dining'
  | 'Fuel & Transit'
  | 'Digital Goods'
  | 'Healthcare';

export type Region = 'North America' | 'Europe' | 'Asia-Pacific' | 'Latin America' | 'Middle East';

export type RuleId = 'R1_VELOCITY' | 'R2_OUTLIER' | 'R3_MIDNIGHT_GEO' | 'R4_DUPLICATE_STRUCT';

export type ConfusionClass = 'TP' | 'FP' | 'FN' | 'TN';

export type DuplicateHandlingMode = 'flag_structuring' | 'drop_exact';

export type OutlierMethod = 'either' | 'zscore' | 'iqr' | 'both';

export type DefectTag =
  | 'exact_duplicate'
  | 'near_duplicate'
  | 'midnight_burst'
  | 'negative_amount'
  | 'missing_merchant'
  | null;

export interface RawTransaction {
  transactionId: string;
  cardId: string;
  cardTier: CardTier;
  customerName: string;
  customerHomeRegion: Region;
  merchantId: string;
  merchantName: string;
  merchantCategory: MerchantCategory | '';
  txTimestamp: string; // ISO-8601 UTC
  amountUsd: number;
  channel: Channel;
  txRegion: Region;
  isInternational: boolean;
  isFraudLabelled: 0 | 1;
  injectedDefect?: DefectTag;
}

export interface EnrichedTransaction extends RawTransaction {
  epochMs: number;
  dateKey: string;
  hourOfDay: number;
  minutesSinceMidnight: number;
  isMidnightWindow: boolean;
  crossesMidnightFromPrev: boolean;
  secondsSincePrevCardTx: number | null;
  rollingWindowTxCount: number;
  rollingWindowAmountUsd: number;
  categoryMean: number;
  categoryStd: number;
  categoryZScore: number;
  categoryIqrUpper: number;
  isIqrOutlier: boolean;
  isExactDuplicate: boolean;
  isNearDuplicate: boolean;
  duplicateGroupId: string | null;
  isDroppedByCleaning: boolean;
  cleaningIssue: string | null;
  triggeredRules: RuleId[];
  ruleReasons: string[];
  riskScore: number;
  isFlagged: boolean;
  confusionClass: ConfusionClass;
}

export interface RuleConfig {
  velocityLimit: number;
  velocityWindowMin: number;
  zScoreCutoff: number;
  outlierMethod: OutlierMethod;
  midnightMinAmount: number;
  duplicateWindowSec: number;
  duplicateHandling: DuplicateHandlingMode;
  enabledRules: Record<RuleId, boolean>;
}

export interface EvaluationMetrics {
  totalRawRows: number;
  totalEvaluatedRows: number;
  labelledFraudCount: number;
  flaggedCount: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number;
  recall: number;
  f1Score: number;
  falsePositiveRate: number;
  accuracy: number;
  imbalanceRatio: number;
  flaggedVolumeUsd: number;
  fraudPreventedUsd: number;
  missedFraudUsd: number;
  falseAlarmVolumeUsd: number;
}

export interface RuleMetricSummary {
  ruleId: RuleId;
  ruleName: string;
  shortName: string;
  layer: 'Oracle SQL Window' | 'Python Outlier' | 'Hybrid Midnight' | 'Python + SQL Dedup';
  description: string;
  flaggedCount: number;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1Score: number;
}

export interface DataQualityReport {
  rawRowCount: number;
  cleanRowCount: number;
  exactDuplicateCount: number;
  nearDuplicatePairCount: number;
  midnightBoundaryTxCount: number;
  midnightCrossingsCount: number;
  negativeOrZeroAmountCount: number;
  missingFieldCount: number;
  labelledFraudRaw: number;
  labelledFraudClean: number;
  legitimateCountClean: number;
  classImbalanceRatio: string;
  fraudPrevalencePct: number;
  sampleIssues: Array<{
    transactionId: string;
    cardId: string;
    txTimestamp: string;
    amountUsd: number;
    issueType: string;
    resolution: string;
  }>;
}

export interface SlicerFilters {
  searchQuery: string;
  category: MerchantCategory | 'ALL';
  channel: Channel | 'ALL';
  cardTier: CardTier | 'ALL';
  rule: RuleId | 'ALL';
  confusionClass: ConfusionClass | 'ALL';
  timeBand: 'ALL' | 'MIDNIGHT' | 'DAYTIME' | 'EVENING';
  flaggedOnly: boolean;
}

export const RULE_METADATA: Record<
  RuleId,
  {
    name: string;
    shortName: string;
    layer: 'Oracle SQL Window' | 'Python Outlier' | 'Hybrid Midnight' | 'Python + SQL Dedup';
    description: string;
  }
> = {
  R1_VELOCITY: {
    name: 'Card Velocity Burst',
    shortName: 'Velocity Burst',
    layer: 'Oracle SQL Window',
    description:
      'Detects rapid bursts of transactions on the same card within a sliding 10-minute window using Oracle RANGE BETWEEN INTERVAL.',
  },
  R2_OUTLIER: {
    name: 'Category Amount Outlier',
    shortName: 'Amount Outlier',
    layer: 'Python Outlier',
    description:
      'Flags high-value transactions exceeding merchant-category Z-score and Tukey IQR (Q3 + 1.5×IQR) thresholds.',
  },
  R3_MIDNIGHT_GEO: {
    name: 'Midnight & Channel/Geo Anomaly',
    shortName: 'Midnight Anomaly',
    layer: 'Hybrid Midnight',
    description:
      'Captures elevated off-hours spending (23:30–01:00 UTC) paired with international or card-not-present/ATM channels.',
  },
  R4_DUPLICATE_STRUCT: {
    name: 'Rapid Near-Duplicate / Structuring',
    shortName: 'Duplicate Split',
    layer: 'Python + SQL Dedup',
    description:
      'Identifies split-ticket or repeated authorization attempts on the same card within a tight inter-transaction LAG window.',
  },
};
