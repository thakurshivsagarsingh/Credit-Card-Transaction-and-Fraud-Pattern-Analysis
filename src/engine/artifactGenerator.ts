import {
  DataQualityReport,
  EnrichedTransaction,
  EvaluationMetrics,
  RawTransaction,
  RuleConfig,
  RuleMetricSummary,
} from '../types/fraud';

export interface ProjectDeliverableFile {
  path: string;
  title: string;
  category: 'Python' | 'Oracle SQL' | 'Power BI' | 'Documentation' | 'Data CSV';
  language: 'python' | 'sql' | 'dax' | 'markdown' | 'json' | 'csv';
  description: string;
  content: string;
}

function pct(val: number): string {
  return `${(val * 100).toFixed(2)}%`;
}

function usd(val: number): string {
  return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function generateRawCsv(rows: RawTransaction[]): string {
  const header = [
    'transaction_id',
    'card_id',
    'card_tier',
    'customer_name',
    'customer_home_region',
    'merchant_id',
    'merchant_name',
    'merchant_category',
    'tx_timestamp',
    'amount_usd',
    'channel',
    'tx_region',
    'is_international',
    'is_fraud_labelled',
  ].join(',');

  const body = rows.map((r) =>
    [
      r.transactionId,
      r.cardId,
      r.cardTier,
      `"${r.customerName}"`,
      `"${r.customerHomeRegion}"`,
      r.merchantId,
      `"${r.merchantName}"`,
      `"${r.merchantCategory}"`,
      r.txTimestamp,
      r.amountUsd.toFixed(2),
      r.channel,
      `"${r.txRegion}"`,
      r.isInternational ? 1 : 0,
      r.isFraudLabelled,
    ].join(',')
  );
  return [header, ...body].join('\n');
}

export function generateEnrichedCsv(rows: EnrichedTransaction[]): string {
  const header = [
    'transaction_id',
    'card_id',
    'card_tier',
    'merchant_id',
    'merchant_name',
    'merchant_category',
    'tx_timestamp',
    'date_key',
    'hour_of_day',
    'is_midnight_window',
    'crosses_midnight',
    'seconds_since_prev_tx',
    'rolling_window_tx_count',
    'amount_usd',
    'category_z_score',
    'is_iqr_outlier',
    'is_exact_duplicate',
    'is_near_duplicate',
    'channel',
    'tx_region',
    'is_international',
    'triggered_rules',
    'is_flagged',
    'is_fraud_labelled',
    'confusion_class',
    'risk_score',
  ].join(',');

  const body = rows
    .filter((r) => !r.isDroppedByCleaning)
    .map((r) =>
      [
        r.transactionId,
        r.cardId,
        r.cardTier,
        r.merchantId,
        `"${r.merchantName}"`,
        `"${r.merchantCategory}"`,
        r.txTimestamp,
        r.dateKey,
        r.hourOfDay,
        r.isMidnightWindow ? 1 : 0,
        r.crossesMidnightFromPrev ? 1 : 0,
        r.secondsSincePrevCardTx ?? '',
        r.rollingWindowTxCount,
        r.amountUsd.toFixed(2),
        r.categoryZScore.toFixed(2),
        r.isIqrOutlier ? 1 : 0,
        r.isExactDuplicate ? 1 : 0,
        r.isNearDuplicate ? 1 : 0,
        r.channel,
        `"${r.txRegion}"`,
        r.isInternational ? 1 : 0,
        `"${r.triggeredRules.join('|')}"`,
        r.isFlagged ? 1 : 0,
        r.isFraudLabelled,
        r.confusionClass,
        r.riskScore,
      ].join(',')
    );
  return [header, ...body].join('\n');
}

export function buildProjectDeliverables(params: {
  rawRows: RawTransaction[];
  enrichedRows: EnrichedTransaction[];
  config: RuleConfig;
  metrics: EvaluationMetrics;
  ruleSummaries: RuleMetricSummary[];
  qualityReport: DataQualityReport;
}): ProjectDeliverableFile[] {
  const { rawRows, enrichedRows, config, metrics, ruleSummaries, qualityReport } = params;

  const pythonScript = `"""
Credit Card Transaction & Fraud Pattern Analysis
Python Data Cleaning, Outlier Detection & Rule Evaluation Pipeline
"""

import pandas as pd
import numpy as np
from sklearn.metrics import confusion_matrix, precision_score, recall_score, f1_score


VELOCITY_LIMIT = ${config.velocityLimit}
VELOCITY_WINDOW_MINUTES = ${config.velocityWindowMin}
ZSCORE_CUTOFF = ${config.zScoreCutoff}
MIDNIGHT_MIN_AMOUNT = ${config.midnightMinAmount}
DUPLICATE_WINDOW_SEC = ${config.duplicateWindowSec}
DUPLICATE_MODE = "${config.duplicateHandling}"  # "flag_structuring" or "drop_exact"


def load_and_clean(csv_path: str) -> tuple[pd.DataFrame, dict]:
    raw_df = pd.read_csv(csv_path)
    audit = {"raw_rows": len(raw_df)}

    # 1. Normalize UTC timestamps so midnight crossings (23:55 -> 00:04) remain monotonic
    raw_df["tx_timestamp"] = pd.to_datetime(raw_df["tx_timestamp"], utc=True, errors="coerce")
    raw_df = raw_df.dropna(subset=["tx_timestamp"]).copy()

    # 2. Quarantine non-positive amounts
    neg_mask = raw_df["amount_usd"] <= 0
    audit["non_positive_amounts"] = int(neg_mask.sum())
    df = raw_df.loc[~neg_mask].copy()

    # 3. Impute missing merchant metadata
    missing_mask = df["merchant_category"].isna() | (df["merchant_category"].astype(str).str.strip() == "")
    audit["missing_merchant_fields"] = int(missing_mask.sum())
    df["merchant_category"] = df["merchant_category"].replace("", np.nan).fillna("Digital Goods")
    df["merchant_name"] = df["merchant_name"].replace("", np.nan).fillna("Unclassified Merchant")

    # 4. Sort chronologically by card and epoch timestamp (handles midnight rollover cleanly)
    df = df.sort_values(["card_id", "tx_timestamp"]).reset_index(drop=True)
    df["epoch_sec"] = df["tx_timestamp"].astype("int64") // 10**9

    # 5. Exact duplicate gateway retry detection (15s bucket)
    df["bucket_15s"] = df["epoch_sec"] // 15
    exact_dup_mask = df.duplicated(
        subset=["card_id", "merchant_id", "amount_usd", "bucket_15s"], keep="first"
    )
    audit["exact_duplicates"] = int(exact_dup_mask.sum())
    df["is_exact_duplicate"] = exact_dup_mask.astype(int)

    if DUPLICATE_MODE == "drop_exact":
        df = df.loc[~exact_dup_mask].reset_index(drop=True)

    audit["clean_rows"] = len(df)
    fraud_count = int(df["is_fraud_labelled"].sum())
    audit["imbalance_ratio"] = f"{round((len(df) - fraud_count) / max(1, fraud_count))}:1"
    return df, audit


def engineer_features_and_rules(df: pd.DataFrame) -> pd.DataFrame:
    # Midnight edge-case handling: minutes since 00:00 UTC + continuous inter-tx delta
    df["hour_of_day"] = df["tx_timestamp"].dt.hour
    df["minutes_since_midnight"] = df["hour_of_day"] * 60 + df["tx_timestamp"].dt.minute
    df["is_midnight_window"] = (
        (df["minutes_since_midnight"] >= 23 * 60 + 30) | (df["minutes_since_midnight"] <= 60)
    )

    df["prev_epoch_sec"] = df.groupby("card_id")["epoch_sec"].shift(1)
    df["seconds_since_prev_tx"] = df["epoch_sec"] - df["prev_epoch_sec"]
    df["prev_merchant_id"] = df.groupby("card_id")["merchant_id"].shift(1)
    df["prev_amount_usd"] = df.groupby("card_id")["amount_usd"].shift(1)

    # Sliding N-minute card velocity count (date-rollover safe via rolling time index)
    df_indexed = df.set_index("tx_timestamp")
    rolling_counts = (
        df_indexed.groupby("card_id")["amount_usd"]
        .rolling(f"{VELOCITY_WINDOW_MINUTES}min")
        .count()
        .reset_index(level=0, drop=True)
    )
    df["rolling_window_tx_count"] = rolling_counts.values

    # Category-level Z-Score & Tukey IQR outliers
    cat_stats = df.groupby("merchant_category")["amount_usd"].agg(
        cat_mean="mean",
        cat_std=lambda s: max(1.0, float(s.std(ddof=1))),
        q1=lambda s: float(s.quantile(0.25)),
        q3=lambda s: float(s.quantile(0.75)),
    )
    cat_stats["iqr_upper"] = cat_stats["q3"] + 1.5 * (cat_stats["q3"] - cat_stats["q1"])
    df = df.merge(cat_stats[["cat_mean", "cat_std", "iqr_upper"]], on="merchant_category", how="left")
    df["category_z_score"] = (df["amount_usd"] - df["cat_mean"]) / df["cat_std"]
    df["is_iqr_outlier"] = df["amount_usd"] > df["iqr_upper"]

    # Rule 1: Velocity Burst
    df["flag_r1_velocity"] = df["rolling_window_tx_count"] >= VELOCITY_LIMIT

    # Rule 2: Statistical Amount Outlier
    df["flag_r2_outlier"] = (df["category_z_score"] >= ZSCORE_CUTOFF) | df["is_iqr_outlier"]

    # Rule 3: Midnight Off-Hours + Channel/International Anomaly
    df["flag_r3_midnight_geo"] = (
        df["is_midnight_window"]
        & (df["amount_usd"] >= MIDNIGHT_MIN_AMOUNT)
        & ((df["is_international"] == 1) | (df["channel"].isin(["Online", "ATM"])))
    )

    # Rule 4: Rapid Near-Duplicate / Split-Ticket Structuring
    near_amt = (df["amount_usd"] - df["prev_amount_usd"]).abs() <= np.maximum(5.0, df["amount_usd"] * 0.05)
    same_merch = df["merchant_id"] == df["prev_merchant_id"]
    df["flag_r4_duplicate_struct"] = (
        df["seconds_since_prev_tx"].notna()
        & (df["seconds_since_prev_tx"] <= DUPLICATE_WINDOW_SEC)
        & (same_merch | near_amt)
    )

    rule_cols = [
        "flag_r1_velocity",
        "flag_r2_outlier",
        "flag_r3_midnight_geo",
        "flag_r4_duplicate_struct",
    ]
    df["is_flagged"] = df[rule_cols].any(axis=1).astype(int)
    return df


def evaluate_against_labels(df: pd.DataFrame) -> None:
    y_true = df["is_fraud_labelled"].astype(int)
    y_pred = df["is_flagged"].astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred).ravel()
    print(f"Ensemble Confusion Matrix -> TP: {tp}, FP: {fp}, FN: {fn}, TN: {tn}")
    print(
        f"Precision: {precision_score(y_true, y_pred):.4f} | "
        f"Recall: {recall_score(y_true, y_pred):.4f} | "
        f"F1: {f1_score(y_true, y_pred):.4f}"
    )

    for col in ["flag_r1_velocity", "flag_r2_outlier", "flag_r3_midnight_geo", "flag_r4_duplicate_struct"]:
        p = precision_score(y_true, df[col].astype(int), zero_division=0)
        r = recall_score(y_true, df[col].astype(int), zero_division=0)
        print(f"  {col}: Flagged={int(df[col].sum())}, Precision={p:.4f}, Recall={r:.4f}")


if __name__ == "__main__":
    clean_df, audit_summary = load_and_clean("transactions_raw.csv")
    print("Data Quality Audit:", audit_summary)
    scored_df = engineer_features_and_rules(clean_df)
    evaluate_against_labels(scored_df)
    scored_df.to_csv("transactions_enriched_powerbi.csv", index=False)
`;

  const notebookJson = JSON.stringify(
    {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: {
        kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' },
        language_info: { name: 'python', version: '3.11' },
      },
      cells: [
        {
          cell_type: 'markdown',
          metadata: {},
          source: [
            '# Credit Card Transaction & Fraud Pattern Analysis\n',
            'Handles class imbalance profiling, duplicate deduplication, midnight boundary normalization, IQR/Z-score outlier flagging, and precision/recall benchmarking against labelled fraud.',
          ],
        },
        {
          cell_type: 'code',
          execution_count: null,
          metadata: {},
          outputs: [],
          source: [
            'import pandas as pd\n',
            'import numpy as np\n',
            'from fraud_cleaning_and_rules import load_and_clean, engineer_features_and_rules, evaluate_against_labels\n',
            '\n',
            'df_clean, audit = load_and_clean("transactions_raw.csv")\n',
            'print("Audit Summary:", audit)',
          ],
        },
        {
          cell_type: 'code',
          execution_count: null,
          metadata: {},
          outputs: [],
          source: [
            'df_scored = engineer_features_and_rules(df_clean)\n',
            'evaluate_against_labels(df_scored)\n',
            'df_scored[df_scored["is_flagged"] == 1][["transaction_id", "card_id", "tx_timestamp", "amount_usd", "rolling_window_tx_count", "category_z_score", "is_fraud_labelled"]].head(15)',
          ],
        },
      ],
    },
    null,
    2
  );

  const oracleDdl = `-- ============================================================================
-- 01_ddl_star_schema.sql
-- Oracle Database 19c / 21c Star Schema for Credit Card Fraud Pattern Analysis
-- ============================================================================

-- Raw Staging Table (ingested via SQL*Loader or External Table)
CREATE TABLE stg_transactions_raw (
    transaction_id        VARCHAR2(32)   NOT NULL,
    card_id               VARCHAR2(32)   NOT NULL,
    card_tier             VARCHAR2(24),
    customer_name         VARCHAR2(120),
    customer_home_region  VARCHAR2(48),
    merchant_id           VARCHAR2(32)   NOT NULL,
    merchant_name         VARCHAR2(120),
    merchant_category     VARCHAR2(64),
    tx_timestamp_str      VARCHAR2(40)   NOT NULL,
    amount_usd            NUMBER(12, 2)  NOT NULL,
    channel               VARCHAR2(24),
    tx_region             VARCHAR2(48),
    is_international      NUMBER(1)      DEFAULT 0,
    is_fraud_labelled     NUMBER(1)      DEFAULT 0
);

-- Dimension 1: Cardholder
CREATE TABLE dim_cardholder (
    card_key              NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    card_id               VARCHAR2(32)   NOT NULL UNIQUE,
    card_tier             VARCHAR2(24)   NOT NULL,
    customer_name         VARCHAR2(120)  NOT NULL,
    home_region           VARCHAR2(48)   NOT NULL
);

-- Dimension 2: Merchant
CREATE TABLE dim_merchant (
    merchant_key          NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    merchant_id           VARCHAR2(32)   NOT NULL UNIQUE,
    merchant_name         VARCHAR2(120)  NOT NULL,
    merchant_category     VARCHAR2(64)   NOT NULL
);

-- Dimension 3: Time (includes Midnight Edge-Case Flag)
CREATE TABLE dim_time (
    time_key              NUMBER         PRIMARY KEY, -- YYYYMMDDHH24
    full_date             DATE           NOT NULL,
    hour_of_day           NUMBER(2)      NOT NULL,
    time_band             VARCHAR2(24)   NOT NULL,
    is_midnight_window    NUMBER(1)      NOT NULL
);

-- Dimension 4: Fraud Rule Metadata
CREATE TABLE dim_fraud_rule (
    rule_id               VARCHAR2(32)   PRIMARY KEY,
    rule_name             VARCHAR2(80)   NOT NULL,
    rule_layer            VARCHAR2(40)   NOT NULL,
    threshold_summary     VARCHAR2(160)  NOT NULL
);

-- Fact Table: Cleansed Transactions & Computed Window Metrics
CREATE TABLE fact_transactions (
    transaction_id        VARCHAR2(32)   PRIMARY KEY,
    card_key              NUMBER         NOT NULL REFERENCES dim_cardholder(card_key),
    merchant_key          NUMBER         NOT NULL REFERENCES dim_merchant(merchant_key),
    time_key              NUMBER         NOT NULL REFERENCES dim_time(time_key),
    tx_timestamp          TIMESTAMP WITH TIME ZONE NOT NULL,
    amount_usd            NUMBER(12, 2)  NOT NULL,
    channel               VARCHAR2(24)   NOT NULL,
    tx_region             VARCHAR2(48)   NOT NULL,
    is_international      NUMBER(1)      DEFAULT 0 NOT NULL,
    seconds_since_prev_tx NUMBER(10),
    rolling_10m_tx_count  NUMBER(5),
    category_z_score      NUMBER(8, 2),
    is_iqr_outlier        NUMBER(1)      DEFAULT 0,
    is_near_duplicate     NUMBER(1)      DEFAULT 0,
    is_flagged            NUMBER(1)      DEFAULT 0 NOT NULL,
    is_fraud_labelled     NUMBER(1)      DEFAULT 0 NOT NULL,
    confusion_class       VARCHAR2(2)    CHECK (confusion_class IN ('TP','FP','FN','TN'))
);

-- Bridge Table: Many-to-Many Rule Trigger Audit
CREATE TABLE bridge_tx_rule_flags (
    transaction_id        VARCHAR2(32)   NOT NULL REFERENCES fact_transactions(transaction_id),
    rule_id               VARCHAR2(32)   NOT NULL REFERENCES dim_fraud_rule(rule_id),
    triggered_at          TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP,
    CONSTRAINT pk_bridge_tx_rule PRIMARY KEY (transaction_id, rule_id)
);

CREATE INDEX idx_fact_tx_card_ts ON fact_transactions (card_key, tx_timestamp);
CREATE INDEX idx_fact_tx_flagged ON fact_transactions (is_flagged, is_fraud_labelled);
`;

  const oracleLoad = `-- ============================================================================
-- 02_load_and_staging.sql
-- Cleanses staging rows, resolves missing fields, deduplicates gateway retries,
-- and populates Star Schema Dimensions & Fact table.
-- ============================================================================

-- Seed Fraud Rule Dimension
MERGE INTO dim_fraud_rule tgt
USING (
    SELECT 'R1_VELOCITY' AS rule_id, 'Card Velocity Burst' AS rule_name, 'Oracle SQL Window' AS rule_layer, '>= ${config.velocityLimit} tx in ${config.velocityWindowMin} min' AS threshold_summary FROM dual UNION ALL
    SELECT 'R2_OUTLIER', 'Category Amount Outlier', 'Python Outlier', 'Z >= ${config.zScoreCutoff} or Amount > Q3+1.5*IQR' FROM dual UNION ALL
    SELECT 'R3_MIDNIGHT_GEO', 'Midnight & Channel/Geo Anomaly', 'Hybrid Midnight', '23:30-01:00 UTC, Amt >= $${config.midnightMinAmount}, Online/ATM/Intl' FROM dual UNION ALL
    SELECT 'R4_DUPLICATE_STRUCT', 'Rapid Near-Duplicate / Structuring', 'Python + SQL Dedup', 'Same card+merchant/amount <= ${config.duplicateWindowSec}s' FROM dual
) src
ON (tgt.rule_id = src.rule_id)
WHEN NOT MATCHED THEN
    INSERT (rule_id, rule_name, rule_layer, threshold_summary)
    VALUES (src.rule_id, src.rule_name, src.rule_layer, src.threshold_summary);

-- Populate Dimensions from Staging
MERGE INTO dim_cardholder tgt
USING (
    SELECT DISTINCT card_id,
           NVL(card_tier, 'Standard') AS card_tier,
           NVL(customer_name, 'Unknown') AS customer_name,
           NVL(customer_home_region, 'North America') AS home_region
    FROM stg_transactions_raw
) src
ON (tgt.card_id = src.card_id)
WHEN NOT MATCHED THEN
    INSERT (card_id, card_tier, customer_name, home_region)
    VALUES (src.card_id, src.card_tier, src.customer_name, src.home_region);

MERGE INTO dim_merchant tgt
USING (
    SELECT DISTINCT merchant_id,
           NVL(NULLIF(TRIM(merchant_name), ''), 'Unclassified Merchant') AS merchant_name,
           NVL(NULLIF(TRIM(merchant_category), ''), 'Digital Goods') AS merchant_category
    FROM stg_transactions_raw
) src
ON (tgt.merchant_id = src.merchant_id)
WHEN NOT MATCHED THEN
    INSERT (merchant_id, merchant_name, merchant_category)
    VALUES (src.merchant_id, src.merchant_name, src.merchant_category);

-- Populate Dim_Time
MERGE INTO dim_time tgt
USING (
    SELECT DISTINCT
        TO_NUMBER(TO_CHAR(TO_TIMESTAMP_TZ(tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'YYYYMMDDHH24')) AS time_key,
        TRUNC(TO_TIMESTAMP_TZ(tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) AS full_date,
        TO_NUMBER(TO_CHAR(TO_TIMESTAMP_TZ(tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'HH24')) AS hour_of_day,
        CASE
            WHEN TO_NUMBER(TO_CHAR(TO_TIMESTAMP_TZ(tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'HH24MI')) >= 2330
              OR TO_NUMBER(TO_CHAR(TO_TIMESTAMP_TZ(tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'HH24MI')) <= 100
            THEN 'Midnight Window'
            WHEN TO_NUMBER(TO_CHAR(TO_TIMESTAMP_TZ(tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'HH24')) BETWEEN 6 AND 17
            THEN 'Daytime'
            ELSE 'Evening'
        END AS time_band,
        CASE
            WHEN TO_NUMBER(TO_CHAR(TO_TIMESTAMP_TZ(tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'HH24MI')) >= 2330
              OR TO_NUMBER(TO_CHAR(TO_TIMESTAMP_TZ(tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'HH24MI')) <= 100
            THEN 1 ELSE 0
        END AS is_midnight_window
    FROM stg_transactions_raw
    WHERE amount_usd > 0
) src
ON (tgt.time_key = src.time_key)
WHEN NOT MATCHED THEN
    INSERT (time_key, full_date, hour_of_day, time_band, is_midnight_window)
    VALUES (src.time_key, src.full_date, src.hour_of_day, src.time_band, src.is_midnight_window);

-- Load Fact Table with ROW_NUMBER() Deduplication on 15-Second Gateway Retry Buckets
INSERT INTO fact_transactions (
    transaction_id, card_key, merchant_key, time_key, tx_timestamp,
    amount_usd, channel, tx_region, is_international, is_fraud_labelled
)
WITH parsed AS (
    SELECT
        s.*,
        TO_TIMESTAMP_TZ(s.tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS parsed_ts,
        ROW_NUMBER() OVER (
            PARTITION BY s.card_id, s.merchant_id, s.amount_usd,
                         TRUNC((CAST(TO_TIMESTAMP_TZ(s.tx_timestamp_str, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS DATE) - DATE '1970-01-01') * 86400 / 15)
            ORDER BY s.transaction_id
        ) AS dup_rn
    FROM stg_transactions_raw s
    WHERE s.amount_usd > 0
)
SELECT
    p.transaction_id,
    c.card_key,
    m.merchant_key,
    TO_NUMBER(TO_CHAR(p.parsed_ts, 'YYYYMMDDHH24')),
    p.parsed_ts,
    p.amount_usd,
    NVL(p.channel, 'Online'),
    NVL(p.tx_region, 'North America'),
    NVL(p.is_international, 0),
    NVL(p.is_fraud_labelled, 0)
FROM parsed p
JOIN dim_cardholder c ON c.card_id = p.card_id
JOIN dim_merchant m ON m.merchant_id = p.merchant_id
WHERE p.dup_rn = 1;

COMMIT;
`;

  const sqlLoaderCtl = `-- SQL*Loader Control File: transactions_load.ctl
LOAD DATA
INFILE 'transactions_raw.csv'
BADFILE 'transactions_raw.bad'
DISCARDFILE 'transactions_raw.dsc'
INTO TABLE stg_transactions_raw
APPEND
FIELDS TERMINATED BY ',' OPTIONALLY ENCLOSED BY '"'
TRAILING NULLCOLS
(
  transaction_id,
  card_id,
  card_tier,
  customer_name,
  customer_home_region,
  merchant_id,
  merchant_name,
  merchant_category,
  tx_timestamp_str,
  amount_usd,
  channel,
  tx_region,
  is_international,
  is_fraud_labelled
)`;

  const oracleQueries = `-- ============================================================================
-- 03_velocity_and_fraud_queries.sql
-- Oracle SQL Window Functions for Midnight-Safe Velocity, Outliers & Evaluation
-- ============================================================================

-- 1. Midnight-Safe Velocity Burst & Inter-Transaction LAG Analysis
WITH tx_windowed AS (
    SELECT
        f.transaction_id,
        c.card_id,
        m.merchant_category,
        f.tx_timestamp,
        f.amount_usd,
        f.channel,
        f.is_international,
        f.is_fraud_labelled,
        -- True elapsed seconds across midnight boundaries (CAST AS DATE subtraction)
        ROUND(
            (CAST(f.tx_timestamp AT TIME ZONE 'UTC' AS DATE) -
             CAST(LAG(f.tx_timestamp AT TIME ZONE 'UTC') OVER (
                 PARTITION BY f.card_key ORDER BY f.tx_timestamp
             ) AS DATE)) * 86400
        ) AS seconds_since_prev_tx,
        -- Rolling ${config.velocityWindowMin}-minute transaction count per card (spans 23:55 -> 00:05 cleanly)
        COUNT(*) OVER (
            PARTITION BY f.card_key
            ORDER BY f.tx_timestamp
            RANGE BETWEEN INTERVAL '${config.velocityWindowMin}' MINUTE PRECEDING AND CURRENT ROW
        ) AS rolling_window_tx_count,
        -- Category Z-Score using analytical AVG and STDDEV
        ROUND(
            (f.amount_usd - AVG(f.amount_usd) OVER (PARTITION BY m.merchant_category)) /
            NULLIF(STDDEV(f.amount_usd) OVER (PARTITION BY m.merchant_category), 0),
            2
        ) AS category_z_score,
        LAG(m.merchant_id) OVER (PARTITION BY f.card_key ORDER BY f.tx_timestamp) AS prev_merchant_id,
        LAG(f.amount_usd) OVER (PARTITION BY f.card_key ORDER BY f.tx_timestamp) AS prev_amount_usd
    FROM fact_transactions f
    JOIN dim_cardholder c ON c.card_key = f.card_key
    JOIN dim_merchant m ON m.merchant_key = f.merchant_key
),
rule_scored AS (
    SELECT
        t.*,
        CASE WHEN rolling_window_tx_count >= ${config.velocityLimit} THEN 1 ELSE 0 END AS r1_velocity,
        CASE WHEN category_z_score >= ${config.zScoreCutoff} THEN 1 ELSE 0 END AS r2_outlier,
        CASE
            WHEN (TO_NUMBER(TO_CHAR(tx_timestamp AT TIME ZONE 'UTC', 'HH24MI')) >= 2330
               OR TO_NUMBER(TO_CHAR(tx_timestamp AT TIME ZONE 'UTC', 'HH24MI')) <= 100)
             AND amount_usd >= ${config.midnightMinAmount}
             AND (is_international = 1 OR channel IN ('Online', 'ATM'))
            THEN 1 ELSE 0
        END AS r3_midnight_geo,
        CASE
            WHEN seconds_since_prev_tx IS NOT NULL
             AND seconds_since_prev_tx <= ${config.duplicateWindowSec}
             AND (prev_merchant_id IS NOT NULL AND ABS(amount_usd - prev_amount_usd) <= GREATEST(5, amount_usd * 0.05))
            THEN 1 ELSE 0
        END AS r4_duplicate_struct
    FROM tx_windowed t
)
-- 2. Compare Flagged vs Labelled Fraud & Report Precision / Recall
SELECT
    COUNT(*) AS total_transactions,
    SUM(is_fraud_labelled) AS labelled_fraud,
    SUM(CASE WHEN (r1_velocity + r2_outlier + r3_midnight_geo + r4_duplicate_struct) > 0 THEN 1 ELSE 0 END) AS flagged_transactions,
    SUM(CASE WHEN (r1_velocity + r2_outlier + r3_midnight_geo + r4_duplicate_struct) > 0 AND is_fraud_labelled = 1 THEN 1 ELSE 0 END) AS true_positives,
    SUM(CASE WHEN (r1_velocity + r2_outlier + r3_midnight_geo + r4_duplicate_struct) > 0 AND is_fraud_labelled = 0 THEN 1 ELSE 0 END) AS false_positives,
    SUM(CASE WHEN (r1_velocity + r2_outlier + r3_midnight_geo + r4_duplicate_struct) = 0 AND is_fraud_labelled = 1 THEN 1 ELSE 0 END) AS false_negatives,
    ROUND(
        SUM(CASE WHEN (r1_velocity + r2_outlier + r3_midnight_geo + r4_duplicate_struct) > 0 AND is_fraud_labelled = 1 THEN 1 ELSE 0 END) /
        NULLIF(SUM(CASE WHEN (r1_velocity + r2_outlier + r3_midnight_geo + r4_duplicate_struct) > 0 THEN 1 ELSE 0 END), 0),
        4
    ) AS precision_score,
    ROUND(
        SUM(CASE WHEN (r1_velocity + r2_outlier + r3_midnight_geo + r4_duplicate_struct) > 0 AND is_fraud_labelled = 1 THEN 1 ELSE 0 END) /
        NULLIF(SUM(is_fraud_labelled), 0),
        4
    ) AS recall_score
FROM rule_scored;
`;

  const oracleViews = `-- ============================================================================
-- 04_powerbi_views.sql
-- Power BI Consumption Views for DirectQuery / Import Slicers & Drill-Down
-- ============================================================================

CREATE OR REPLACE VIEW vw_pbi_flagged_transactions AS
SELECT
    f.transaction_id,
    c.card_id,
    c.card_tier,
    c.customer_name,
    m.merchant_name,
    m.merchant_category,
    t.full_date,
    t.hour_of_day,
    t.time_band,
    t.is_midnight_window,
    f.tx_timestamp,
    f.amount_usd,
    f.channel,
    f.tx_region,
    f.is_international,
    f.seconds_since_prev_tx,
    f.rolling_10m_tx_count,
    f.category_z_score,
    f.is_iqr_outlier,
    f.is_near_duplicate,
    f.is_flagged,
    f.is_fraud_labelled,
    f.confusion_class
FROM fact_transactions f
JOIN dim_cardholder c ON c.card_key = f.card_key
JOIN dim_merchant m   ON m.merchant_key = f.merchant_key
JOIN dim_time t       ON t.time_key = f.time_key;

CREATE OR REPLACE VIEW vw_pbi_rule_performance AS
SELECT
    r.rule_id,
    r.rule_name,
    r.rule_layer,
    COUNT(b.transaction_id) AS flagged_count,
    SUM(CASE WHEN f.is_fraud_labelled = 1 THEN 1 ELSE 0 END) AS true_positives,
    SUM(CASE WHEN f.is_fraud_labelled = 0 THEN 1 ELSE 0 END) AS false_positives,
    ROUND(
        SUM(CASE WHEN f.is_fraud_labelled = 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(b.transaction_id), 0),
        4
    ) AS precision_score
FROM dim_fraud_rule r
LEFT JOIN bridge_tx_rule_flags b ON b.rule_id = r.rule_id
LEFT JOIN fact_transactions f    ON f.transaction_id = b.transaction_id
GROUP BY r.rule_id, r.rule_name, r.rule_layer;
`;

  const daxMeasures = `// ============================================================================
// Power BI DAX Measures — CardGuard Fraud Intelligence
// Table: vw_pbi_flagged_transactions
// ============================================================================

Total Transactions = COUNTROWS('vw_pbi_flagged_transactions')

Labelled Fraud Count =
CALCULATE(
    COUNTROWS('vw_pbi_flagged_transactions'),
    'vw_pbi_flagged_transactions'[is_fraud_labelled] = 1
)

Labelled Fraud Rate =
DIVIDE([Labelled Fraud Count], [Total Transactions], 0)

Flagged Transactions =
CALCULATE(
    COUNTROWS('vw_pbi_flagged_transactions'),
    'vw_pbi_flagged_transactions'[is_flagged] = 1
)

True Positives (TP) =
CALCULATE(
    COUNTROWS('vw_pbi_flagged_transactions'),
    'vw_pbi_flagged_transactions'[confusion_class] = "TP"
)

False Positives (FP) =
CALCULATE(
    COUNTROWS('vw_pbi_flagged_transactions'),
    'vw_pbi_flagged_transactions'[confusion_class] = "FP"
)

False Negatives (FN) =
CALCULATE(
    COUNTROWS('vw_pbi_flagged_transactions'),
    'vw_pbi_flagged_transactions'[confusion_class] = "FN"
)

Precision =
DIVIDE([True Positives (TP)], [Flagged Transactions], 0)

Recall (Detection Rate) =
DIVIDE([True Positives (TP)], [Labelled Fraud Count], 0)

F1 Score =
VAR P = [Precision]
VAR R = [Recall (Detection Rate)]
RETURN DIVIDE(2 * P * R, P + R, 0)

Fraud Loss Prevented ($) =
CALCULATE(
    SUM('vw_pbi_flagged_transactions'[amount_usd]),
    'vw_pbi_flagged_transactions'[confusion_class] = "TP"
)

Missed Fraud Exposure ($) =
CALCULATE(
    SUM('vw_pbi_flagged_transactions'[amount_usd]),
    'vw_pbi_flagged_transactions'[confusion_class] = "FN"
)

Midnight Flagged Rate =
DIVIDE(
    CALCULATE([Flagged Transactions], 'vw_pbi_flagged_transactions'[is_midnight_window] = 1),
    CALCULATE([Total Transactions], 'vw_pbi_flagged_transactions'[is_midnight_window] = 1),
    0
)`;

  const powerQueryM = `// Power Query (M) Script for Power BI Desktop
// Connects to the cleaned CSV export (or Oracle Database via Oracle.Database)
let
    Source = Csv.Document(
        File.Contents("transactions_enriched_powerbi.csv"),
        [Delimiter=",", Columns=26, Encoding=65001, QuoteStyle=QuoteStyle.Csv]
    ),
    PromotedHeaders = Table.PromoteHeaders(Source, [PromoteAllScalars=true]),
    ChangedTypes = Table.TransformColumnTypes(PromotedHeaders, {
        {"transaction_id", type text},
        {"card_id", type text},
        {"card_tier", type text},
        {"merchant_id", type text},
        {"merchant_name", type text},
        {"merchant_category", type text},
        {"tx_timestamp", type datetimezone},
        {"date_key", type date},
        {"hour_of_day", Int64.Type},
        {"is_midnight_window", Int64.Type},
        {"crosses_midnight", Int64.Type},
        {"seconds_since_prev_tx", Int64.Type},
        {"rolling_window_tx_count", Int64.Type},
        {"amount_usd", Currency.Type},
        {"category_z_score", type number},
        {"is_iqr_outlier", Int64.Type},
        {"is_exact_duplicate", Int64.Type},
        {"is_near_duplicate", Int64.Type},
        {"channel", type text},
        {"tx_region", type text},
        {"is_international", Int64.Type},
        {"triggered_rules", type text},
        {"is_flagged", Int64.Type},
        {"is_fraud_labelled", Int64.Type},
        {"confusion_class", type text},
        {"risk_score", Int64.Type}
    }),
    AddedTimeBand = Table.AddColumn(ChangedTypes, "Time Band", each
        if [is_midnight_window] = 1 then "Midnight Window (23:30-01:00)"
        else if [hour_of_day] >= 6 and [hour_of_day] < 18 then "Daytime (06:00-17:59)"
        else "Evening (18:00-23:29)", type text)
in
    AddedTimeBand`;

  const pbixGuide = `# Power BI Dashboard (.pbix) Assembly & PDF Export Guide

> **Note:** \`.pbix\` is a proprietary Microsoft Power BI Desktop binary archive. Use the cleaned CSV (\`data/transactions_enriched_powerbi.csv\`) or Oracle Views (\`oracle_sql/04_powerbi_views.sql\`), along with \`power_query_transform.m\` and \`dax_measures.dax\`, to build and save the live \`.pbix\` file in under 5 minutes.

## 1. Data Ingestion & Star Schema Relationships
1. Open **Power BI Desktop** -> **Get Data** -> **Blank Query** -> paste \`power_query_transform.m\` (or connect to Oracle using \`vw_pbi_flagged_transactions\` and \`vw_pbi_rule_performance\`).
2. Verify 1-to-Many relationships on \`card_id\`, \`merchant_id\`, and \`date_key\` if loading Star Schema tables separately.
3. Paste all measures from \`dax_measures.dax\` into a dedicated \`_Measures\` table.

## 2. Dashboard Layout (3 Pages)
- **Page 1 — Executive Fraud Overview**:
  - Top KPI Cards: \`Total Transactions\`, \`Labelled Fraud Count\`, \`Flagged Transactions\`, \`Precision\`, \`Recall (Detection Rate)\`, \`F1 Score\`.
  - Visual 1: Flagged vs. Labelled Fraud by Hour of Day (highlight \`is_midnight_window = 1\`).
  - Visual 2: Confusion Matrix Heatmap (\`TP\`, \`FP\`, \`FN\`, \`TN\`).
  - Visual 3: Rule Precision vs. Recall Clustered Bar Chart.
- **Page 2 — Flagged-Transaction Slicers & Drill-Down**:
  - Slicers: \`merchant_category\`, \`channel\`, \`card_tier\`, \`Time Band\`, \`confusion_class\`.
  - Matrix / Table with drill-down hierarchy: \`merchant_category\` -> \`merchant_name\` -> \`transaction_id\`.
- **Page 3 — Cardholder Velocity Drill-Through**:
  - Set \`card_id\` as Drill-Through field; plot chronological \`amount_usd\` and \`rolling_window_tx_count\`.

## 3. Exporting Dashboard to PDF
- In the web workbench, click **Export Dashboard PDF** to immediately generate a filter-aware multi-page PDF report.
- In Power BI Desktop: go to **File -> Export -> Export to PDF** to publish all report pages as a static PDF snapshot.`;

  const problemKpis = `# Problem Statement & KPI Definitions

## Problem Statement
Retail and commercial card issuers process thousands of authorizations daily where fraudulent transactions represent less than 2% of total volume (**heavy class imbalance**). Naive accuracy metrics mask missed fraud, while uncleaned payment feeds suffer from **duplicate gateway retries** and **midnight timestamp rollovers** (\`23:55\` to \`00:05\`) that break naive day-partitioned velocity queries.

This project builds a transparent, multi-layer detection pipeline combining **Python** statistical cleaning and outlier detection, **Oracle SQL** sliding-window velocity analysis, and a **Power BI** flagged-transaction monitoring dashboard—benchmarking rule flags directly against labelled fraud ground truth.

## Formal KPI Definitions
| KPI | Formula | Target / Interpretation |
| :--- | :--- | :--- |
| **Labelled Fraud Rate** | \`Labelled Fraud / Total Clean Tx\` | Measures class imbalance (~${qualityReport.fraudPrevalencePct.toFixed(2)}%, ratio ${qualityReport.classImbalanceRatio}). |
| **Precision** | \`TP / (TP + FP)\` | Share of flagged alerts that are true fraud (controls analyst false-alarm workload). |
| **Recall (Detection Rate)** | \`TP / (TP + FN)\` | Share of all actual fraud successfully intercepted by the rule ensemble. |
| **F1 Score** | \`2 * (Precision * Recall) / (Precision + Recall)\` | Harmonic mean balancing false-positive cost and missed-fraud loss under class imbalance. |
| **False Positive Rate (FPR)** | \`FP / (FP + TN)\` | Legitimate customer transactions disrupted by false alerts. |
| **Fraud Loss Prevented ($)** | \`SUM(amount_usd WHERE TP)\` | Gross dollar exposure stopped before settlement. |`;

  const dqReportMd = `# Data-Quality & Class Imbalance Audit Report

- **Raw Records Ingested**: ${qualityReport.rawRowCount.toLocaleString()}
- **Clean Evaluated Records**: ${qualityReport.cleanRowCount.toLocaleString()}
- **Class Imbalance Ratio**: **${qualityReport.classImbalanceRatio}** (${qualityReport.labelledFraudClean} labelled fraud vs. ${qualityReport.legitimateCountClean.toLocaleString()} legitimate; ${qualityReport.fraudPrevalencePct.toFixed(2)}% prevalence)
- **Exact Duplicate Gateway Retries Detected**: ${qualityReport.exactDuplicateCount} (within 15s on identical card, merchant, and amount)
- **Near-Duplicate Split-Ticket Pairs**: ${qualityReport.nearDuplicatePairCount} (within ${config.duplicateWindowSec}s window)
- **Midnight Window Transactions (23:30–01:00 UTC)**: ${qualityReport.midnightBoundaryTxCount}
- **Cross-Midnight Card Sequences**: ${qualityReport.midnightCrossingsCount} (continuous epoch delta prevents negative or reset velocity counts)
- **Non-Positive Amounts Quarantined**: ${qualityReport.negativeOrZeroAmountCount}
- **Missing Merchant Metadata Imputed**: ${qualityReport.missingFieldCount}

## Mitigation Controls Applied
1. **Imbalanced Classes**: Evaluated strictly with Precision, Recall, F1, and Dollar Exposure rather than raw accuracy (${pct(metrics.accuracy)} accuracy would remain >98% even with zero fraud caught).
2. **Duplicate Transactions**: Partitioned exact gateway retries using Oracle \`ROW_NUMBER()\` over 15-second buckets while preserving intentional split-ticket structuring pairs for Rule 4.
3. **Midnight Boundary Edge Cases**: Normalized all timestamps to UTC \`TIMESTAMP WITH TIME ZONE\` / epoch seconds before computing \`LAG()\` and \`RANGE BETWEEN INTERVAL '${config.velocityWindowMin}' MINUTE PRECEDING\`.`;

  const insightsMd = `# Executive Fraud Pattern Insights Summary

## Ensemble Performance Summary
- **Flagged Transactions**: ${metrics.flaggedCount} vs. **Labelled Fraud**: ${metrics.labelledFraudCount}
- **True Positives (TP)**: ${metrics.tp} | **False Positives (FP)**: ${metrics.fp} | **False Negatives (FN)**: ${metrics.fn}
- **Precision**: **${pct(metrics.precision)}** | **Recall**: **${pct(metrics.recall)}** | **F1 Score**: **${pct(metrics.f1Score)}**
- **Fraud Loss Prevented**: **${usd(metrics.fraudPreventedUsd)}** (Missed Fraud Exposure: ${usd(metrics.missedFraudUsd)})

## Rule-by-Rule Findings
${ruleSummaries
  .map(
    (r) =>
      `- **${r.ruleName} (${r.layer})**: Flagged ${r.flaggedCount} | TP ${r.tp} / FP ${r.fp} | Precision **${pct(r.precision)}** | Recall **${pct(r.recall)}**`
  )
  .join('\n')}

## Key Risk Patterns Identified
1. **Midnight Velocity Bursts**: Multi-authorization bursts crossing \`23:55 -> 00:05 UTC\` represent high-severity automated card-testing attacks that evade daily-partitioned batch checks.
2. **Category-Normalized Outliers vs. Corporate Spend**: High Z-score thresholds (\`${config.zScoreCutoff}σ\`) catch high-ticket Electronics and Luxury fraud, while Corporate-tier cards account for most legitimate false positives.
3. **Rapid Split-Ticket Structuring**: Repeated authorizations under 2 minutes at the same merchant capture threshold-evasion attempts missed by single-transaction amount caps.`;

  const readmeMd = `# Credit Card Transaction & Fraud Pattern Analysis (Python · Oracle SQL · Power BI)

End-to-end banking fraud analytics pipeline detecting velocity bursts, statistical amount outliers, midnight off-hours anomalies, and rapid duplicate structuring—benchmarking rule alerts against labelled fraud under heavy class imbalance.

## Repository Contents
- \`python/fraud_cleaning_and_rules.py\` — Pandas cleaning, midnight normalization, IQR/Z-score outlier detection, and sklearn precision/recall reporting
- \`python/credit_card_fraud_analysis.ipynb\` — Interactive Jupyter notebook workflow
- \`oracle_sql/01_ddl_star_schema.sql\` — Star schema DDL (\`FACT_TRANSACTIONS\`, \`DIM_CARDHOLDER\`, \`DIM_MERCHANT\`, \`DIM_TIME\`, \`DIM_FRAUD_RULE\`)
- \`oracle_sql/02_load_and_staging.sql\` & \`transactions_load.ctl\` — SQL*Loader + \`ROW_NUMBER()\` deduplication merge
- \`oracle_sql/03_velocity_and_fraud_queries.sql\` — \`LAG()\` and \`RANGE BETWEEN INTERVAL\` window queries across midnight
- \`oracle_sql/04_powerbi_views.sql\` — BI-ready reporting views
- \`power_bi/dax_measures.dax\`, \`power_query_transform.m\`, \`PBIX_DASHBOARD_BUILD_GUIDE.md\` — Power BI semantic model, slicers, drill-down, and PDF export
- \`docs/\` — Problem Statement & KPIs, Data-Quality Report, Insights Summary, GitHub Setup, and Demo Video Script
- \`data/\` — Raw and cleaned/enriched CSVs ready for immediate execution`;

  const githubGuide = `# GitHub Repository Setup & Publishing Guide

\`\`\`bash
git init credit-card-fraud-analysis
cd credit-card-fraud-analysis
# Unzip the exported bundle into this folder
git add .
git commit -m "feat: initial Python, Oracle SQL, and Power BI fraud analysis pipeline"
git branch -M main
git remote add origin https://github.com/<your-username>/credit-card-fraud-analysis.git
git push -u origin main
\`\`\`

## Recommended Repo Hygiene
- Commit \`.py\`, \`.ipynb\`, \`.sql\`, \`.dax\`, \`.m\`, \`docs/*.md\`, and sample CSVs under 10 MB.
- Exclude large raw production exports (>50 MB) and Oracle wallet credentials via \`.gitignore\`.
- Export the Power BI output dashboard to PDF and commit \`power_bi/CardGuard_Fraud_Dashboard_Output.pdf\` alongside your \`.pbix\` file for instant reviewer preview on GitHub.`;

  const demoVideoScript = `# 3-Minute Demo Video Script & Storyboard

## Scene 1 (0:00–0:35) — Problem Statement & Class Imbalance
- **Visual**: Open CardGuard Fraud Intelligence Executive Dashboard.
- **Narration**: "In banking fraud detection, fewer than 2% of transactions are fraudulent. Today we walk through our end-to-end Credit Card Fraud Pattern Analysis built with Python, Oracle SQL, and Power BI."

## Scene 2 (0:35–1:25) — Data Quality, Duplicates & Midnight Edge Cases
- **Visual**: Switch to **Data Quality Audit** tab, highlight Exact Duplicates, Negative Amounts, and \`23:55 -> 00:05\` Midnight Boundary Crossings.
- **Narration**: "Raw payment feeds contain gateway retry duplicates and cross-midnight card bursts. Our Python cleaning script and Oracle \`ROW_NUMBER()\` / \`RANGE BETWEEN\` window functions normalize UTC epoch time so velocity checks never break at midnight."

## Scene 3 (1:25–2:25) — Power BI Flagged-Transaction View, Slicers & Drill-Down
- **Visual**: Return to **Power BI Dashboard**, click Merchant Category and Midnight Time Band slicers, click Confusion Quadrant \`TP\` and open a Cardholder Velocity Drawer.
- **Narration**: "Here in the flagged-transaction view, we benchmark 4 fraud rules against labelled fraud—achieving ${pct(metrics.precision)} Precision and ${pct(metrics.recall)} Recall. Clicking any alert opens the cardholder's chronological velocity trail."

## Scene 4 (2:25–3:00) — Rule Tuning, PDF Export & Code Review
- **Visual**: Adjust a threshold in **Rule Lab**, then click **Export Dashboard PDF** and browse the **Code & Docs Hub**.
- **Narration**: "Finally, we export the filtered Power BI output directly to a multi-page PDF with graphs for risk committee review and inspect our Python, Oracle SQL, DAX, and documentation artifacts."`;

  return [
    {
      path: 'python/fraud_cleaning_and_rules.py',
      title: 'Python Cleaning & Outlier Script',
      category: 'Python',
      language: 'python',
      description: 'Pandas deduplication, midnight UTC normalization, IQR/Z-score outliers, 4 rules, and sklearn evaluation.',
      content: pythonScript,
    },
    {
      path: 'python/credit_card_fraud_analysis.ipynb',
      title: 'Jupyter Analysis Notebook (.ipynb)',
      category: 'Python',
      language: 'json',
      description: 'Executable Jupyter notebook importing the cleaning and rule evaluation pipeline.',
      content: notebookJson,
    },
    {
      path: 'oracle_sql/01_ddl_star_schema.sql',
      title: 'Oracle DDL — Star Schema',
      category: 'Oracle SQL',
      language: 'sql',
      description: 'Creates staging table, 4 dimension tables, fact table, bridge rule table, and performance indexes.',
      content: oracleDdl,
    },
    {
      path: 'oracle_sql/02_load_and_staging.sql',
      title: 'Oracle Load, Impute & Dedup Merge',
      category: 'Oracle SQL',
      language: 'sql',
      description: 'Populates dimensions and deduplicates 15s gateway retries using ROW_NUMBER() window partitioning.',
      content: oracleLoad,
    },
    {
      path: 'oracle_sql/transactions_load.ctl',
      title: 'SQL*Loader Control File (.ctl)',
      category: 'Oracle SQL',
      language: 'sql',
      description: 'Bulk loads raw CSV transactions into stg_transactions_raw.',
      content: sqlLoaderCtl,
    },
    {
      path: 'oracle_sql/03_velocity_and_fraud_queries.sql',
      title: 'Oracle Window Velocity & Evaluation SQL',
      category: 'Oracle SQL',
      language: 'sql',
      description: 'LAG() and RANGE BETWEEN INTERVAL sliding window queries plus Flagged vs Labelled Precision/Recall SQL.',
      content: oracleQueries,
    },
    {
      path: 'oracle_sql/04_powerbi_views.sql',
      title: 'Oracle Power BI Reporting Views',
      category: 'Oracle SQL',
      language: 'sql',
      description: 'Production views vw_pbi_flagged_transactions and vw_pbi_rule_performance for Power BI.',
      content: oracleViews,
    },
    {
      path: 'power_bi/dax_measures.dax',
      title: 'Power BI DAX Measures Library',
      category: 'Power BI',
      language: 'dax',
      description: 'Precision, Recall, F1, TP/FP/FN counts, Fraud Loss Prevented ($), and Midnight Flag Rate.',
      content: daxMeasures,
    },
    {
      path: 'power_bi/power_query_transform.m',
      title: 'Power Query (M) Ingestion Script',
      category: 'Power BI',
      language: 'dax',
      description: 'Typed ingestion and Time Band enrichment for Power BI Desktop.',
      content: powerQueryM,
    },
    {
      path: 'power_bi/PBIX_DASHBOARD_BUILD_GUIDE.md',
      title: 'Power BI (.pbix) & PDF Export Guide',
      category: 'Power BI',
      language: 'markdown',
      description: 'Step-by-step Star Schema, slicer, drill-through, and PDF export instructions for Power BI Desktop.',
      content: pbixGuide,
    },
    {
      path: 'docs/PROBLEM_STATEMENT_AND_KPIS.md',
      title: 'Problem Statement & KPI Definitions',
      category: 'Documentation',
      language: 'markdown',
      description: 'Banking fraud problem definition and mathematical KPI specifications.',
      content: problemKpis,
    },
    {
      path: 'docs/DATA_QUALITY_REPORT.md',
      title: 'Data-Quality & Imbalance Report',
      category: 'Documentation',
      language: 'markdown',
      description: 'Live audit of duplicates, midnight crossings, non-positive amounts, and class imbalance.',
      content: dqReportMd,
    },
    {
      path: 'docs/INSIGHTS_SUMMARY.md',
      title: 'Executive Insights Summary',
      category: 'Documentation',
      language: 'markdown',
      description: 'Precision/recall trade-offs, risk hotspots, and business recommendations.',
      content: insightsMd,
    },
    {
      path: 'README.md',
      title: 'Project README',
      category: 'Documentation',
      language: 'markdown',
      description: 'Full repository overview, stack architecture, and execution steps.',
      content: readmeMd,
    },
    {
      path: 'docs/GITHUB_REPO_SETUP.md',
      title: 'GitHub Repository Setup Guide',
      category: 'Documentation',
      language: 'markdown',
      description: 'Git initialization, commit structure, and artifact hygiene checklist.',
      content: githubGuide,
    },
    {
      path: 'docs/DEMO_VIDEO_SCRIPT.md',
      title: 'Demo Video Script & Storyboard',
      category: 'Documentation',
      language: 'markdown',
      description: '3-minute narrated walkthrough script covering all project milestones.',
      content: demoVideoScript,
    },
    {
      path: 'data/transactions_raw.csv',
      title: 'Raw Credit Card Dataset CSV',
      category: 'Data CSV',
      language: 'csv',
      description: `${rawRows.length.toLocaleString()} raw transactions including duplicates, midnight bursts, and defects.`,
      content: generateRawCsv(rawRows),
    },
    {
      path: 'data/transactions_enriched_powerbi.csv',
      title: 'Cleaned & Flagged Power BI Dataset CSV',
      category: 'Data CSV',
      language: 'csv',
      description: 'Enriched transactions with velocity counts, Z-scores, rule flags, and confusion classes.',
      content: generateEnrichedCsv(enrichedRows),
    },
  ];
}
