import {
  ConfusionClass,
  DataQualityReport,
  EnrichedTransaction,
  EvaluationMetrics,
  RULE_METADATA,
  RawTransaction,
  RuleConfig,
  RuleId,
  RuleMetricSummary,
  SlicerFilters,
} from '../types/fraud';

export const DEFAULT_RULE_CONFIG: RuleConfig = {
  velocityLimit: 3,
  velocityWindowMin: 10,
  zScoreCutoff: 2.8,
  outlierMethod: 'either',
  midnightMinAmount: 240,
  duplicateWindowSec: 120,
  duplicateHandling: 'flag_structuring',
  enabledRules: {
    R1_VELOCITY: true,
    R2_OUTLIER: true,
    R3_MIDNIGHT_GEO: true,
    R4_DUPLICATE_STRUCT: true,
  },
};

export const DEFAULT_SLICERS: SlicerFilters = {
  searchQuery: '',
  category: 'ALL',
  channel: 'ALL',
  cardTier: 'ALL',
  rule: 'ALL',
  confusionClass: 'ALL',
  timeBand: 'ALL',
  flaggedOnly: false,
};

function computePercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function evaluateFraudPipeline(
  rawRows: RawTransaction[],
  config: RuleConfig
): {
  transactions: EnrichedTransaction[];
  qualityReport: DataQualityReport;
  metrics: EvaluationMetrics;
  ruleSummaries: RuleMetricSummary[];
} {
  // Sort chronologically first (epoch-safe across midnight boundaries)
  const sortedRaw = [...rawRows].sort(
    (a, b) => Date.parse(a.txTimestamp) - Date.parse(b.txTimestamp)
  );

  // Step 1: Data Quality Inspection & Exact Duplicate Detection (ROW_NUMBER partition key)
  const exactSeen = new Map<string, number>();
  let exactDuplicateCount = 0;
  let negativeOrZeroAmountCount = 0;
  let missingFieldCount = 0;
  const sampleIssues: DataQualityReport['sampleIssues'] = [];

  const normalized = sortedRaw.map((row) => {
    const epochMs = Date.parse(row.txTimestamp);
    const d = new Date(epochMs);
    const hourOfDay = d.getUTCHours();
    const minutesSinceMidnight = hourOfDay * 60 + d.getUTCMinutes();
    const dateKey = row.txTimestamp.slice(0, 10);
    const isMidnightWindow = minutesSinceMidnight >= 23 * 60 + 30 || minutesSinceMidnight <= 60;

    const hasNegAmount = row.amountUsd <= 0;
    const hasMissing = !row.merchantCategory || !row.merchantName;
    if (hasNegAmount) negativeOrZeroAmountCount++;
    if (hasMissing) missingFieldCount++;

    // Exact duplicate key: same card, merchantId, amount within 15 seconds (e.g. gateway double-post)
    const bucket15s = Math.floor(epochMs / 15000);
    const exactKey = `${row.cardId}|${row.merchantId}|${row.amountUsd.toFixed(2)}|${bucket15s}`;
    const prevCount = exactSeen.get(exactKey) ?? 0;
    const isExactDuplicate = prevCount > 0;
    exactSeen.set(exactKey, prevCount + 1);
    if (isExactDuplicate) exactDuplicateCount++;

    let cleaningIssue: string | null = null;
    if (hasNegAmount) {
      cleaningIssue = 'Non-positive transaction amount';
    } else if (hasMissing) {
      cleaningIssue = 'Missing merchant category/name';
    } else if (isExactDuplicate) {
      cleaningIssue = 'Exact gateway duplicate (<=15s)';
    }

    const isDroppedByCleaning =
      hasNegAmount || (config.duplicateHandling === 'drop_exact' && isExactDuplicate);

    if (cleaningIssue && sampleIssues.length < 18) {
      sampleIssues.push({
        transactionId: row.transactionId,
        cardId: row.cardId,
        txTimestamp: row.txTimestamp,
        amountUsd: row.amountUsd,
        issueType: cleaningIssue,
        resolution: hasNegAmount
          ? 'Quarantined (excluded from velocity & outlier math)'
          : hasMissing
          ? 'Imputed to "Unclassified" / default profile'
          : config.duplicateHandling === 'drop_exact'
          ? 'Deduplicated via Oracle ROW_NUMBER() = 1'
          : 'Retained & inspected for rapid duplicate structuring',
      });
    }

    return {
      ...row,
      merchantCategory: row.merchantCategory || ('Digital Goods' as const),
      merchantName: row.merchantName || 'Unclassified Merchant',
      epochMs,
      dateKey,
      hourOfDay,
      minutesSinceMidnight,
      isMidnightWindow,
      isExactDuplicate,
      isDroppedByCleaning,
      cleaningIssue,
    };
  });

  // Step 2: Category Statistics (Mean, Std, Q1, Q3, IQR) on clean positive records
  const categoryAmounts = new Map<string, number[]>();
  normalized.forEach((tx) => {
    if (tx.amountUsd > 0 && !tx.isDroppedByCleaning) {
      const arr = categoryAmounts.get(tx.merchantCategory) ?? [];
      arr.push(tx.amountUsd);
      categoryAmounts.set(tx.merchantCategory, arr);
    }
  });

  const catStats = new Map<
    string,
    { mean: number; std: number; iqrUpper: number }
  >();
  categoryAmounts.forEach((vals, cat) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const mean = sorted.reduce((s, v) => s + v, 0) / sorted.length;
    const variance =
      sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, sorted.length - 1);
    const std = Math.max(1, Math.sqrt(variance));
    const q1 = computePercentile(sorted, 0.25);
    const q3 = computePercentile(sorted, 0.75);
    const iqr = q3 - q1;
    catStats.set(cat, { mean, std, iqrUpper: q3 + 1.5 * iqr });
  });

  // Step 3: Per-Card Chronological Window & LAG (Midnight-safe epoch computation)
  const cardHistory = new Map<string, Array<{ epochMs: number; amountUsd: number; merchantId: string; dateKey: string; txId: string }>>();
  const windowMs = config.velocityWindowMin * 60 * 1000;
  const dupWindowMs = config.duplicateWindowSec * 1000;

  let midnightBoundaryTxCount = 0;
  let midnightCrossingsCount = 0;
  let nearDuplicatePairCount = 0;

  const enriched: EnrichedTransaction[] = normalized.map((tx) => {
    if (tx.isMidnightWindow) midnightBoundaryTxCount++;

    const stats = catStats.get(tx.merchantCategory) ?? { mean: 100, std: 50, iqrUpper: 300 };
    const categoryZScore = Number(((tx.amountUsd - stats.mean) / stats.std).toFixed(2));
    const isIqrOutlier = tx.amountUsd > stats.iqrUpper;

    let secondsSincePrevCardTx: number | null = null;
    let crossesMidnightFromPrev = false;
    let rollingWindowTxCount = 1;
    let rollingWindowAmountUsd = tx.amountUsd;
    let isNearDuplicate = false;
    let duplicateGroupId: string | null = null;

    if (!tx.isDroppedByCleaning) {
      const history = cardHistory.get(tx.cardId) ?? [];
      if (history.length > 0) {
        const prev = history[history.length - 1];
        secondsSincePrevCardTx = Math.round((tx.epochMs - prev.epochMs) / 1000);
        if (prev.dateKey !== tx.dateKey && secondsSincePrevCardTx <= 3600) {
          crossesMidnightFromPrev = true;
          midnightCrossingsCount++;
        }

        // Near-duplicate / split-ticket check (not exact retry, within duplicateWindowSec)
        if (
          secondsSincePrevCardTx <= config.duplicateWindowSec &&
          (prev.merchantId === tx.merchantId ||
            Math.abs(prev.amountUsd - tx.amountUsd) <= Math.max(5, tx.amountUsd * 0.05))
        ) {
          isNearDuplicate = true;
          duplicateGroupId = `DUP-${prev.txId}`;
          if (!tx.isExactDuplicate) nearDuplicatePairCount++;
        }
      }

      // Sliding window count & sum (Oracle RANGE BETWEEN INTERVAL '10' MINUTE PRECEDING)
      for (let i = history.length - 1; i >= 0; i--) {
        if (tx.epochMs - history[i].epochMs <= windowMs) {
          rollingWindowTxCount++;
          rollingWindowAmountUsd += history[i].amountUsd;
        } else {
          break;
        }
      }

      // Check for duplicate pair within dupWindowMs across recent card history
      if (!isNearDuplicate) {
        for (let i = history.length - 1; i >= 0; i--) {
          if (tx.epochMs - history[i].epochMs <= dupWindowMs) {
            if (history[i].merchantId === tx.merchantId) {
              isNearDuplicate = true;
              duplicateGroupId = `DUP-${history[i].txId}`;
              break;
            }
          } else {
            break;
          }
        }
      }

      history.push({
        epochMs: tx.epochMs,
        amountUsd: tx.amountUsd,
        merchantId: tx.merchantId,
        dateKey: tx.dateKey,
        txId: tx.transactionId,
      });
      cardHistory.set(tx.cardId, history);
    }

    // Step 4: Evaluate the 4 Fraud Rules
    const triggeredRules: RuleId[] = [];
    const ruleReasons: string[] = [];

    if (!tx.isDroppedByCleaning) {
      // R1: Velocity Burst
      if (config.enabledRules.R1_VELOCITY && rollingWindowTxCount >= config.velocityLimit) {
        triggeredRules.push('R1_VELOCITY');
        ruleReasons.push(
          `${rollingWindowTxCount} card txns in ${config.velocityWindowMin}m window (limit ${config.velocityLimit})`
        );
      }

      // R2: Amount Outlier (Z-Score / IQR)
      const zHit = categoryZScore >= config.zScoreCutoff;
      const outlierHit =
        config.outlierMethod === 'zscore'
          ? zHit
          : config.outlierMethod === 'iqr'
          ? isIqrOutlier
          : config.outlierMethod === 'both'
          ? zHit && isIqrOutlier
          : zHit || isIqrOutlier;
      if (config.enabledRules.R2_OUTLIER && outlierHit) {
        triggeredRules.push('R2_OUTLIER');
        ruleReasons.push(
          `Amount $${tx.amountUsd.toFixed(2)} (${categoryZScore}σ above ${tx.merchantCategory} mean $${stats.mean.toFixed(0)})`
        );
      }

      // R3: Midnight & Channel/Geo Anomaly
      if (
        config.enabledRules.R3_MIDNIGHT_GEO &&
        tx.isMidnightWindow &&
        tx.amountUsd >= config.midnightMinAmount &&
        (tx.isInternational || tx.channel === 'Online' || tx.channel === 'ATM')
      ) {
        triggeredRules.push('R3_MIDNIGHT_GEO');
        ruleReasons.push(
          `Midnight off-hours (${tx.txTimestamp.slice(11, 16)} UTC) ${tx.channel} $${tx.amountUsd.toFixed(0)}`
        );
      }

      // R4: Rapid Near-Duplicate / Split-Ticket Structuring
      if (
        config.enabledRules.R4_DUPLICATE_STRUCT &&
        isNearDuplicate &&
        (config.duplicateHandling === 'flag_structuring' || !tx.isExactDuplicate)
      ) {
        triggeredRules.push('R4_DUPLICATE_STRUCT');
        ruleReasons.push(
          `Repeated/split merchant charge ${secondsSincePrevCardTx ?? 0}s after prior auth`
        );
      }
    }

    const isFlagged = triggeredRules.length > 0;
    const actualFraud = tx.isFraudLabelled === 1;
    let confusionClass: ConfusionClass = 'TN';
    if (isFlagged && actualFraud) confusionClass = 'TP';
    else if (isFlagged && !actualFraud) confusionClass = 'FP';
    else if (!isFlagged && actualFraud) confusionClass = 'FN';

    const riskScore = Math.min(
      100,
      Math.round(
        triggeredRules.length * 26 +
          Math.max(0, categoryZScore) * 7 +
          (tx.isMidnightWindow ? 12 : 0) +
          (tx.isInternational ? 10 : 0)
      )
    );

    return {
      ...tx,
      crossesMidnightFromPrev,
      secondsSincePrevCardTx,
      rollingWindowTxCount,
      rollingWindowAmountUsd: Number(rollingWindowAmountUsd.toFixed(2)),
      categoryMean: Number(stats.mean.toFixed(2)),
      categoryStd: Number(stats.std.toFixed(2)),
      categoryZScore,
      categoryIqrUpper: Number(stats.iqrUpper.toFixed(2)),
      isIqrOutlier,
      isNearDuplicate,
      duplicateGroupId,
      triggeredRules,
      ruleReasons,
      riskScore,
      isFlagged,
      confusionClass,
    };
  });

  // Step 5: Compute Ensemble & Per-Rule Precision / Recall / F1
  const activeRows = enriched.filter((t) => !t.isDroppedByCleaning);
  const metrics = computeMetricsForSubset(activeRows, rawRows.length);

  const ruleIds: RuleId[] = [
    'R1_VELOCITY',
    'R2_OUTLIER',
    'R3_MIDNIGHT_GEO',
    'R4_DUPLICATE_STRUCT',
  ];
  const ruleSummaries: RuleMetricSummary[] = ruleIds.map((ruleId) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    activeRows.forEach((t) => {
      const hit = t.triggeredRules.includes(ruleId);
      const actual = t.isFraudLabelled === 1;
      if (hit && actual) tp++;
      else if (hit && !actual) fp++;
      else if (!hit && actual) fn++;
    });
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    const meta = RULE_METADATA[ruleId];
    return {
      ruleId,
      ruleName: meta.name,
      shortName: meta.shortName,
      layer: meta.layer,
      description: meta.description,
      flaggedCount: tp + fp,
      tp,
      fp,
      fn,
      precision,
      recall,
      f1Score,
    };
  });

  const cleanFraud = activeRows.filter((t) => t.isFraudLabelled === 1).length;
  const cleanLegit = activeRows.length - cleanFraud;
  const imbalanceVal = cleanFraud > 0 ? Math.round(cleanLegit / cleanFraud) : cleanLegit;

  const qualityReport: DataQualityReport = {
    rawRowCount: rawRows.length,
    cleanRowCount: activeRows.length,
    exactDuplicateCount,
    nearDuplicatePairCount,
    midnightBoundaryTxCount,
    midnightCrossingsCount,
    negativeOrZeroAmountCount,
    missingFieldCount,
    labelledFraudRaw: rawRows.filter((r) => r.isFraudLabelled === 1).length,
    labelledFraudClean: cleanFraud,
    legitimateCountClean: cleanLegit,
    classImbalanceRatio: `${imbalanceVal}:1`,
    fraudPrevalencePct: activeRows.length > 0 ? (cleanFraud / activeRows.length) * 100 : 0,
    sampleIssues,
  };

  return { transactions: enriched, qualityReport, metrics, ruleSummaries };
}

export function computeMetricsForSubset(
  rows: EnrichedTransaction[],
  totalRawRows?: number
): EvaluationMetrics {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  let flaggedVolumeUsd = 0;
  let fraudPreventedUsd = 0;
  let missedFraudUsd = 0;
  let falseAlarmVolumeUsd = 0;

  rows.forEach((t) => {
    const amt = Math.max(0, t.amountUsd);
    if (t.confusionClass === 'TP') {
      tp++;
      flaggedVolumeUsd += amt;
      fraudPreventedUsd += amt;
    } else if (t.confusionClass === 'FP') {
      fp++;
      flaggedVolumeUsd += amt;
      falseAlarmVolumeUsd += amt;
    } else if (t.confusionClass === 'FN') {
      fn++;
      missedFraudUsd += amt;
    } else {
      tn++;
    }
  });

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const falsePositiveRate = fp + tn > 0 ? fp / (fp + tn) : 0;
  const accuracy = rows.length > 0 ? (tp + tn) / rows.length : 0;
  const labelledFraudCount = tp + fn;
  const imbalanceRatio =
    labelledFraudCount > 0 ? Math.round((fp + tn) / labelledFraudCount) : fp + tn;

  return {
    totalRawRows: totalRawRows ?? rows.length,
    totalEvaluatedRows: rows.length,
    labelledFraudCount,
    flaggedCount: tp + fp,
    tp,
    fp,
    fn,
    tn,
    precision,
    recall,
    f1Score,
    falsePositiveRate,
    accuracy,
    imbalanceRatio,
    flaggedVolumeUsd,
    fraudPreventedUsd,
    missedFraudUsd,
    falseAlarmVolumeUsd,
  };
}

export function applySlicers(
  rows: EnrichedTransaction[],
  slicers: SlicerFilters
): EnrichedTransaction[] {
  const q = slicers.searchQuery.trim().toLowerCase();
  return rows.filter((t) => {
    if (t.isDroppedByCleaning) return false;
    if (slicers.category !== 'ALL' && t.merchantCategory !== slicers.category) return false;
    if (slicers.channel !== 'ALL' && t.channel !== slicers.channel) return false;
    if (slicers.cardTier !== 'ALL' && t.cardTier !== slicers.cardTier) return false;
    if (slicers.rule !== 'ALL' && !t.triggeredRules.includes(slicers.rule)) return false;
    if (slicers.confusionClass !== 'ALL' && t.confusionClass !== slicers.confusionClass) return false;
    if (slicers.flaggedOnly && !t.isFlagged) return false;
    if (slicers.timeBand === 'MIDNIGHT' && !t.isMidnightWindow) return false;
    if (slicers.timeBand === 'DAYTIME' && (t.hourOfDay < 6 || t.hourOfDay >= 18)) return false;
    if (slicers.timeBand === 'EVENING' && (t.hourOfDay < 18 || t.isMidnightWindow)) return false;
    if (q) {
      const hit =
        t.transactionId.toLowerCase().includes(q) ||
        t.cardId.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q) ||
        t.merchantName.toLowerCase().includes(q) ||
        t.merchantCategory.toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });
}
