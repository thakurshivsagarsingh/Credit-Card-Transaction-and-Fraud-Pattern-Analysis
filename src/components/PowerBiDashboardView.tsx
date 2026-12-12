import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FilterX,
  Search,
} from 'lucide-react';
import {
  CardTier,
  Channel,
  ConfusionClass,
  EnrichedTransaction,
  EvaluationMetrics,
  MerchantCategory,
  RULE_METADATA,
  RuleId,
  RuleMetricSummary,
  SlicerFilters,
} from '../types/fraud';
import { computeMetricsForSubset } from '../engine/fraudEngine';

interface PowerBiDashboardViewProps {
  allTransactions: EnrichedTransaction[];
  filteredTransactions: EnrichedTransaction[];
  slicers: SlicerFilters;
  onUpdateSlicers: (patch: Partial<SlicerFilters>) => void;
  onResetSlicers: () => void;
  onExportPdf: () => void;
  onSelectTransaction: (tx: EnrichedTransaction) => void;
}

const CATEGORIES: Array<MerchantCategory | 'ALL'> = [
  'ALL',
  'Grocery',
  'Electronics',
  'Travel & Airlines',
  'Luxury Retail',
  'Dining',
  'Fuel & Transit',
  'Digital Goods',
  'Healthcare',
];

const CHANNELS: Array<Channel | 'ALL'> = ['ALL', 'Online', 'POS', 'ATM', 'Contactless'];
const TIERS: Array<CardTier | 'ALL'> = ['ALL', 'Standard', 'Gold', 'Platinum', 'Corporate'];
const OUTCOMES: Array<ConfusionClass | 'ALL'> = ['ALL', 'TP', 'FP', 'FN', 'TN'];

function fmtPct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function fmtUsd(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const PowerBiDashboardView: React.FC<PowerBiDashboardViewProps> = ({
  allTransactions,
  filteredTransactions,
  slicers,
  onUpdateSlicers,
  onResetSlicers,
  onExportPdf,
  onSelectTransaction,
}) => {
  const [sortField, setSortField] = useState<'riskScore' | 'amountUsd' | 'txTimestamp' | 'rollingWindowTxCount'>('riskScore');
  const [sortDesc, setSortDesc] = useState(true);
  const [page, setPage] = useState(0);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const pageSize = 16;

  const filteredMetrics: EvaluationMetrics = useMemo(
    () => computeMetricsForSubset(filteredTransactions, allTransactions.length),
    [filteredTransactions, allTransactions.length]
  );

  const filteredRuleSummaries: RuleMetricSummary[] = useMemo(() => {
    const ruleIds: RuleId[] = [
      'R1_VELOCITY',
      'R2_OUTLIER',
      'R3_MIDNIGHT_GEO',
      'R4_DUPLICATE_STRUCT',
    ];
    return ruleIds.map((ruleId) => {
      let tp = 0;
      let fp = 0;
      let fn = 0;
      filteredTransactions.forEach((t) => {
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
  }, [filteredTransactions]);

  const hourlyBuckets = useMemo(() => {
    const buckets = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      total: 0,
      flagged: 0,
      labelled: 0,
      isMidnight: hour === 23 || hour === 0,
    }));
    filteredTransactions.forEach((t) => {
      const b = buckets[t.hourOfDay];
      if (!b) return;
      b.total++;
      if (t.isFlagged) b.flagged++;
      if (t.isFraudLabelled === 1) b.labelled++;
    });
    return buckets;
  }, [filteredTransactions]);

  const maxHourlyBar = useMemo(
    () => Math.max(4, ...hourlyBuckets.map((b) => Math.max(b.flagged, b.labelled))),
    [hourlyBuckets]
  );

  const categoryStats = useMemo(() => {
    const map = new Map<string, { total: number; flagged: number; fraud: number; vol: number }>();
    filteredTransactions.forEach((t) => {
      const cur = map.get(t.merchantCategory) ?? { total: 0, flagged: 0, fraud: 0, vol: 0 };
      cur.total++;
      if (t.isFlagged) cur.flagged++;
      if (t.isFraudLabelled === 1) cur.fraud++;
      cur.vol += t.amountUsd;
      map.set(t.merchantCategory, cur);
    });
    return Array.from(map.entries())
      .map(([cat, s]) => ({ category: cat as MerchantCategory, ...s }))
      .sort((a, b) => b.flagged - a.flagged || b.fraud - a.fraud);
  }, [filteredTransactions]);

  const maxCatCount = useMemo(
    () => Math.max(2, ...categoryStats.map((c) => Math.max(c.flagged, c.fraud))),
    [categoryStats]
  );

  const sortedRows = useMemo(() => {
    const copy = [...filteredTransactions];
    copy.sort((a, b) => {
      let diff = 0;
      if (sortField === 'txTimestamp') {
        diff = a.epochMs - b.epochMs;
      } else {
        diff = a[sortField] - b[sortField];
      }
      return sortDesc ? -diff : diff;
    });
    return copy;
  }, [filteredTransactions, sortField, sortDesc]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = sortedRows.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const toggleSort = (field: typeof sortField) => {
    if (sortField === field) setSortDesc(!sortDesc);
    else {
      setSortField(field);
      setSortDesc(true);
    }
    setPage(0);
  };

  const hasActiveSlicers =
    slicers.searchQuery !== '' ||
    slicers.category !== 'ALL' ||
    slicers.channel !== 'ALL' ||
    slicers.cardTier !== 'ALL' ||
    slicers.rule !== 'ALL' ||
    slicers.confusionClass !== 'ALL' ||
    slicers.timeBand !== 'ALL' ||
    slicers.flaggedOnly;

  const hoveredBucket = hoveredHour !== null ? hourlyBuckets[hoveredHour] : null;

  return (
    <div className="space-y-5">
      {/* Power BI Report Header & Slicer Ribbon */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
              Power BI Flagged-Transaction Output View
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Interactive slicers cross-filter all visuals and KPIs · Click any bar, quadrant, or transaction row to drill down
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {hasActiveSlicers && (
              <button
                type="button"
                onClick={() => {
                  onResetSlicers();
                  setPage(0);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FilterX className="w-3.5 h-3.5" />
                Reset Slicers
              </button>
            )}
            <button
              type="button"
              onClick={onExportPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 text-blue-700" />
              Export PDF with Graphs
            </button>
          </div>
        </div>

        {/* Slicers Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 pt-3 border-t border-slate-100">
          <div className="lg:col-span-2 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={slicers.searchQuery}
              onChange={(e) => {
                onUpdateSlicers({ searchQuery: e.target.value });
                setPage(0);
              }}
              placeholder="Search Tx ID, Card ID, Merchant..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>

          <select
            aria-label="Merchant Category Slicer"
            value={slicers.category}
            onChange={(e) => {
              onUpdateSlicers({ category: e.target.value as MerchantCategory | 'ALL' });
              setPage(0);
            }}
            className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-600"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          <select
            aria-label="Channel Slicer"
            value={slicers.channel}
            onChange={(e) => {
              onUpdateSlicers({ channel: e.target.value as Channel | 'ALL' });
              setPage(0);
            }}
            className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-600"
          >
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? 'All Channels' : c}
              </option>
            ))}
          </select>

          <select
            aria-label="Card Tier Slicer"
            value={slicers.cardTier}
            onChange={(e) => {
              onUpdateSlicers({ cardTier: e.target.value as CardTier | 'ALL' });
              setPage(0);
            }}
            className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-600"
          >
            {TIERS.map((t) => (
              <option key={t} value={t}>
                {t === 'ALL' ? 'All Card Tiers' : t}
              </option>
            ))}
          </select>

          <select
            aria-label="Time Band Slicer"
            value={slicers.timeBand}
            onChange={(e) => {
              onUpdateSlicers({ timeBand: e.target.value as SlicerFilters['timeBand'] });
              setPage(0);
            }}
            className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">All Time Bands</option>
            <option value="MIDNIGHT">Midnight (23:30–01:00)</option>
            <option value="DAYTIME">Daytime (06:00–17:59)</option>
            <option value="EVENING">Evening (18:00–23:29)</option>
          </select>

          <button
            type="button"
            onClick={() => {
              onUpdateSlicers({ flaggedOnly: !slicers.flaggedOnly });
              setPage(0);
            }}
            className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              slicers.flaggedOnly
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {slicers.flaggedOnly ? 'Showing Flagged Only' : 'Filter: Flagged Only'}
          </button>
        </div>
      </section>

      {/* Executive KPI Strip */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-2 border-t-slate-800">
          <div className="text-xs text-slate-500">Evaluated Volume</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {filteredMetrics.totalEvaluatedRows.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            Imbalance {filteredMetrics.imbalanceRatio}:1
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-2 border-t-red-600">
          <div className="text-xs text-slate-500">Labelled Fraud</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {filteredMetrics.labelledFraudCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            {((filteredMetrics.labelledFraudCount / Math.max(1, filteredMetrics.totalEvaluatedRows)) * 100).toFixed(2)}% prevalence
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-2 border-t-blue-700">
          <div className="text-xs text-slate-500">Flagged Alerts</div>
          <div className="text-2xl font-semibold text-blue-700 font-mono tabular-nums mt-1">
            {filteredMetrics.flaggedCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            TP {filteredMetrics.tp} · FP {filteredMetrics.fp}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-2 border-t-emerald-600">
          <div className="text-xs text-slate-500">Precision</div>
          <div className="text-2xl font-semibold text-emerald-700 font-mono tabular-nums mt-1">
            {fmtPct(filteredMetrics.precision)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">TP / Flagged</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-2 border-t-slate-700">
          <div className="text-xs text-slate-500">Recall (Catch Rate)</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {fmtPct(filteredMetrics.recall)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            Missed FN: {filteredMetrics.fn}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 border-t-2 border-t-emerald-600">
          <div className="text-xs text-slate-500">Fraud Prevented</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {fmtUsd(filteredMetrics.fraudPreventedUsd)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            F1 Score: {fmtPct(filteredMetrics.f1Score)}
          </div>
        </div>
      </section>

      {/* Primary Charts Split: 24h Hourly Bar Chart + True 2x2 Confusion Matrix & Rule Bars */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* SVG Hourly Chart with Gridlines & Hover Telemetry */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Hourly Flagged Alerts vs. Labelled Fraud (24h UTC)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {hoveredBucket
                  ? `Hour ${String(hoveredBucket.hour).padStart(2, '0')}:00 UTC · ${hoveredBucket.flagged} flagged · ${hoveredBucket.labelled} labelled fraud · ${hoveredBucket.total} total tx`
                  : 'Amber columns mark midnight rollover (23:00 and 00:00) · Click midnight bars to filter'}
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-blue-700 inline-block rounded-xs" />
                Flagged
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-red-600 inline-block rounded-xs" />
                Labelled Fraud
              </span>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <div className="min-w-[540px] relative pl-8 pt-2">
              {/* Y-Axis Gridlines */}
              <div className="relative h-52 border-b border-slate-200">
                {[1, 0.75, 0.5, 0.25, 0].map((tick) => {
                  const val = Math.round(maxHourlyBar * tick);
                  return (
                    <div
                      key={tick}
                      className="absolute inset-x-0 border-t border-dashed border-slate-100 flex items-center"
                      style={{ bottom: `${tick * 100}%` }}
                    >
                      <span className=" -ml-8 w-6 text-right text-[10px] font-mono tabular-nums text-slate-400">
                        {val}
                      </span>
                    </div>
                  );
                })}

                <div className="relative h-full flex items-end gap-1 z-10">
                  {hourlyBuckets.map((b) => {
                    const flagPct = (b.flagged / maxHourlyBar) * 100;
                    const fraudPct = (b.labelled / maxHourlyBar) * 100;
                    return (
                      <button
                        key={b.hour}
                        type="button"
                        onMouseEnter={() => setHoveredHour(b.hour)}
                        onMouseLeave={() => setHoveredHour(null)}
                        onClick={() => {
                          if (b.isMidnight) {
                            onUpdateSlicers({
                              timeBand: slicers.timeBand === 'MIDNIGHT' ? 'ALL' : 'MIDNIGHT',
                            });
                            setPage(0);
                          }
                        }}
                        className={`flex-1 h-full flex flex-col justify-end items-center cursor-pointer rounded-t transition-colors ${
                          b.isMidnight ? 'bg-amber-50/80 hover:bg-amber-100/80' : 'hover:bg-slate-50/90'
                        }`}
                      >
                        <div className="w-full flex items-end justify-center gap-0.5 h-full px-0.5">
                          <div
                            className="w-2 bg-blue-700 rounded-t-xs transition-all"
                            style={{ height: `${Math.max(b.flagged > 0 ? 4 : 0, flagPct)}%` }}
                          />
                          <div
                            className="w-2 bg-red-600 rounded-t-xs transition-all"
                            style={{ height: `${Math.max(b.labelled > 0 ? 4 : 0, fraudPct)}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-1 pt-1.5">
                {hourlyBuckets.map((b) => (
                  <div
                    key={b.hour}
                    className={`flex-1 text-center text-[10px] font-mono tabular-nums ${
                      b.isMidnight ? 'font-semibold text-amber-800' : 'text-slate-500'
                    }`}
                  >
                    {String(b.hour).padStart(2, '0')}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* True 2x2 Confusion Matrix + Rule Precision/Recall */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Confusion Matrix (Click Quadrant to Slice)
              </h2>
              {slicers.confusionClass !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => onUpdateSlicers({ confusionClass: 'ALL' })}
                  className="text-xs text-blue-700 hover:underline cursor-pointer"
                >
                  Clear ({slicers.confusionClass})
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1 text-[11px] font-medium text-slate-500 text-center mb-1.5">
              <span>Actual: Labelled Fraud</span>
              <span>Actual: Legitimate</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  {
                    cls: 'TP' as ConfusionClass,
                    label: 'Flagged · Caught Fraud',
                    val: filteredMetrics.tp,
                    sub: fmtUsd(filteredMetrics.fraudPreventedUsd),
                    tone: 'border-emerald-200 bg-emerald-50/70 text-emerald-900',
                  },
                  {
                    cls: 'FP' as ConfusionClass,
                    label: 'Flagged · False Alarm',
                    val: filteredMetrics.fp,
                    sub: fmtUsd(filteredMetrics.falseAlarmVolumeUsd),
                    tone: 'border-amber-200 bg-amber-50/70 text-amber-900',
                  },
                  {
                    cls: 'FN' as ConfusionClass,
                    label: 'Cleared · Missed Fraud',
                    val: filteredMetrics.fn,
                    sub: fmtUsd(filteredMetrics.missedFraudUsd),
                    tone: 'border-red-200 bg-red-50/70 text-red-900',
                  },
                  {
                    cls: 'TN' as ConfusionClass,
                    label: 'Cleared · Verified Safe',
                    val: filteredMetrics.tn,
                    sub: 'Nominal',
                    tone: 'border-slate-200 bg-slate-50 text-slate-800',
                  },
                ] as const
              ).map((q) => {
                const active = slicers.confusionClass === q.cls;
                return (
                  <button
                    key={q.cls}
                    type="button"
                    onClick={() => {
                      onUpdateSlicers({
                        confusionClass: active ? 'ALL' : q.cls,
                      });
                      setPage(0);
                    }}
                    className={`text-left p-3 rounded-md border transition-all cursor-pointer ${q.tone} ${
                      active ? 'ring-2 ring-blue-700' : 'hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-medium">
                      <span className="truncate">{q.label}</span>
                      <span className="font-mono font-bold ml-1">{q.cls}</span>
                    </div>
                    <div className="text-xl font-semibold font-mono tabular-nums mt-1">
                      {q.val.toLocaleString()}
                    </div>
                    <div className="text-[11px] opacity-80 font-mono tabular-nums">{q.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-800">
                Rule Precision (Blue) vs. Recall (Green)
              </h3>
              {slicers.rule !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => onUpdateSlicers({ rule: 'ALL' })}
                  className="text-xs text-blue-700 hover:underline cursor-pointer"
                >
                  All Rules
                </button>
              )}
            </div>
            <div className="space-y-2">
              {filteredRuleSummaries.map((r) => {
                const active = slicers.rule === r.ruleId;
                return (
                  <button
                    key={r.ruleId}
                    type="button"
                    onClick={() => {
                      onUpdateSlicers({ rule: active ? 'ALL' : r.ruleId });
                      setPage(0);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'border-blue-700 bg-blue-50/60'
                        : 'border-slate-100 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">{r.ruleName}</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {r.flaggedCount} flagged · P {fmtPct(r.precision)} · R {fmtPct(r.recall)}
                      </span>
                    </div>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-700"
                          style={{ width: `${Math.min(100, r.precision * 100)}%` }}
                        />
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-600"
                          style={{ width: `${Math.min(100, r.recall * 100)}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Merchant Category Horizontal Comparison Chart */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Merchant Category Exposure — Flagged Alerts vs. Labelled Fraud
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any category bar to cross-filter the audit log below
            </p>
          </div>
          {slicers.category !== 'ALL' && (
            <button
              type="button"
              onClick={() => onUpdateSlicers({ category: 'ALL' })}
              className="text-xs text-blue-700 hover:underline cursor-pointer"
            >
              Show All Categories
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5">
          {categoryStats.map((c) => {
            const active = slicers.category === c.category;
            const flagW = (c.flagged / maxCatCount) * 100;
            const fraudW = (c.fraud / maxCatCount) * 100;
            return (
              <button
                key={c.category}
                type="button"
                onClick={() => {
                  onUpdateSlicers({ category: active ? 'ALL' : c.category });
                  setPage(0);
                }}
                className={`w-full text-left p-2 rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'border-blue-700 bg-blue-50/60'
                    : 'border-transparent hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium text-slate-800">{c.category}</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    Flagged {c.flagged} · Fraud {c.fraud} / {c.total} ({fmtUsd(c.vol)})
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-blue-700 rounded-full" style={{ width: `${flagW}%` }} />
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-red-600 rounded-full" style={{ width: `${fraudW}%` }} />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Flagged & Evaluated Transaction Drill-Down Grid */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Flagged & Evaluated Transaction Drill-Down Grid
            </h2>
            <p className="text-xs text-slate-500">
              Showing {pageRows.length} of {sortedRows.length.toLocaleString()} matching records · Click any row for cardholder velocity timeline
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Confusion Quadrant Filter"
              value={slicers.confusionClass}
              onChange={(e) => {
                onUpdateSlicers({ confusionClass: e.target.value as ConfusionClass | 'ALL' });
                setPage(0);
              }}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-800"
            >
              {OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {o === 'ALL' ? 'All Outcomes' : `Outcome: ${o}`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                <th className="py-2.5 px-3 whitespace-nowrap">Tx ID</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Card ID</th>
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('txTimestamp')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Timestamp (UTC)
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">Category · Channel</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('amountUsd')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Amount
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('rollingWindowTxCount')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    10m Vel
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Z-Score</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Rules Triggered</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Label</th>
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('riskScore')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Outcome
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    No transactions match the current slicer combination. Try resetting slicers.
                  </td>
                </tr>
              ) : (
                pageRows.map((tx) => {
                  const outcomeColor =
                    tx.confusionClass === 'TP'
                      ? 'text-emerald-700 font-semibold'
                      : tx.confusionClass === 'FP'
                      ? 'text-amber-700 font-semibold'
                      : tx.confusionClass === 'FN'
                      ? 'text-red-700 font-semibold'
                      : 'text-slate-500';

                  return (
                    <tr
                      key={tx.transactionId}
                      onClick={() => onSelectTransaction(tx)}
                      className="hover:bg-blue-50/50 cursor-pointer transition-colors h-10"
                    >
                      <td className="px-3 py-2 font-mono text-slate-900 whitespace-nowrap">
                        {tx.transactionId}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                        {tx.cardId}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {tx.txTimestamp.replace('T', ' ').replace('Z', '')}
                        {tx.crossesMidnightFromPrev && (
                          <span className="ml-1.5 text-[10px] font-sans font-medium text-amber-700">
                            · Midnight Rollover
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                        {tx.merchantCategory} <span className="text-slate-400">·</span> {tx.channel}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {fmtUsd(tx.amountUsd)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {tx.rollingWindowTxCount}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {tx.categoryZScore.toFixed(2)}σ
                      </td>
                      <td className="px-3 py-2 text-slate-700 max-w-[220px] truncate">
                        {tx.triggeredRules.length > 0
                          ? tx.triggeredRules.map((id) => RULE_METADATA[id].shortName).join(' · ')
                          : 'None'}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {tx.isFraudLabelled === 1 ? (
                          <span className="text-red-700 font-medium">Labelled Fraud</span>
                        ) : (
                          <span className="text-slate-500">Legitimate</span>
                        )}
                      </td>
                      <td className={`px-3 py-2 font-mono whitespace-nowrap ${outcomeColor}`}>
                        {tx.confusionClass}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
          <span className="font-mono tabular-nums">
            Page {safePage + 1} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 bg-white rounded disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 bg-white rounded disabled:opacity-40 cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
