import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  EnrichedTransaction,
  EvaluationMetrics,
  OutlierMethod,
  RULE_METADATA,
  RuleConfig,
  RuleId,
  RuleMetricSummary,
} from '../types/fraud';

interface RuleLabViewProps {
  config: RuleConfig;
  onChangeConfig: (next: RuleConfig) => void;
  onResetConfig: () => void;
  metrics: EvaluationMetrics;
  ruleSummaries: RuleMetricSummary[];
  transactions: EnrichedTransaction[];
  onSelectTransaction: (tx: EnrichedTransaction) => void;
}

function fmtPct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

export const RuleLabView: React.FC<RuleLabViewProps> = ({
  config,
  onChangeConfig,
  onResetConfig,
  metrics,
  ruleSummaries,
  transactions,
  onSelectTransaction,
}) => {
  const midnightEdgeCases = useMemo(
    () =>
      transactions
        .filter((t) => !t.isDroppedByCleaning && t.crossesMidnightFromPrev)
        .slice(0, 12),
    [transactions]
  );

  const toggleRule = (ruleId: RuleId) => {
    onChangeConfig({
      ...config,
      enabledRules: {
        ...config.enabledRules,
        [ruleId]: !config.enabledRules[ruleId],
      },
    });
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
            Fraud Rule Lab & Edge-Case Simulator
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Tune Python outlier cutoffs, Oracle SQL velocity windows, duplicate handling, and midnight thresholds in real time
          </p>
        </div>
        <button
          type="button"
          onClick={onResetConfig}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Thresholds
        </button>
      </section>

      {/* Parameter Controls Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* R1: Velocity Burst */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">{RULE_METADATA.R1_VELOCITY.layer}</div>
              <h2 className="text-sm font-semibold text-slate-900 mt-0.5">
                01. {RULE_METADATA.R1_VELOCITY.name}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => toggleRule('R1_VELOCITY')}
              className={`px-3 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                config.enabledRules.R1_VELOCITY
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              {config.enabledRules.R1_VELOCITY ? 'Enabled' : 'Disabled'}
            </button>
          </div>
          <p className="text-xs text-slate-600">{RULE_METADATA.R1_VELOCITY.description}</p>
          <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <label className="block text-xs text-slate-700">
              <div className="flex justify-between mb-1">
                <span>Min Tx in Window</span>
                <span className="font-mono font-semibold tabular-nums">{config.velocityLimit} tx</span>
              </div>
              <input
                type="range"
                min={2}
                max={6}
                step={1}
                value={config.velocityLimit}
                onChange={(e) =>
                  onChangeConfig({ ...config, velocityLimit: Number(e.target.value) })
                }
                className="w-full accent-blue-700"
              />
            </label>
            <label className="block text-xs text-slate-700">
              <div className="flex justify-between mb-1">
                <span>Window Span</span>
                <span className="font-mono font-semibold tabular-nums">{config.velocityWindowMin} min</span>
              </div>
              <input
                type="range"
                min={5}
                max={30}
                step={5}
                value={config.velocityWindowMin}
                onChange={(e) =>
                  onChangeConfig({ ...config, velocityWindowMin: Number(e.target.value) })
                }
                className="w-full accent-blue-700"
              />
            </label>
          </div>
        </div>

        {/* R2: Amount Outlier */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">{RULE_METADATA.R2_OUTLIER.layer}</div>
              <h2 className="text-sm font-semibold text-slate-900 mt-0.5">
                02. {RULE_METADATA.R2_OUTLIER.name}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => toggleRule('R2_OUTLIER')}
              className={`px-3 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                config.enabledRules.R2_OUTLIER
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              {config.enabledRules.R2_OUTLIER ? 'Enabled' : 'Disabled'}
            </button>
          </div>
          <p className="text-xs text-slate-600">{RULE_METADATA.R2_OUTLIER.description}</p>
          <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <label className="block text-xs text-slate-700">
              <div className="flex justify-between mb-1">
                <span>Category Z-Score Cutoff</span>
                <span className="font-mono font-semibold tabular-nums">{config.zScoreCutoff.toFixed(1)}σ</span>
              </div>
              <input
                type="range"
                min={1.8}
                max={4.5}
                step={0.1}
                value={config.zScoreCutoff}
                onChange={(e) =>
                  onChangeConfig({ ...config, zScoreCutoff: Number(e.target.value) })
                }
                className="w-full accent-blue-700"
              />
            </label>
            <label className="block text-xs text-slate-700">
              <div className="mb-1">Outlier Method</div>
              <select
                value={config.outlierMethod}
                onChange={(e) =>
                  onChangeConfig({ ...config, outlierMethod: e.target.value as OutlierMethod })
                }
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
              >
                <option value="either">Z-Score OR IQR (Q3+1.5×IQR)</option>
                <option value="both">Z-Score AND IQR (Strict)</option>
                <option value="zscore">Z-Score Only</option>
                <option value="iqr">Tukey IQR Only</option>
              </select>
            </label>
          </div>
        </div>

        {/* R3: Midnight Anomaly */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">{RULE_METADATA.R3_MIDNIGHT_GEO.layer}</div>
              <h2 className="text-sm font-semibold text-slate-900 mt-0.5">
                03. {RULE_METADATA.R3_MIDNIGHT_GEO.name}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => toggleRule('R3_MIDNIGHT_GEO')}
              className={`px-3 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                config.enabledRules.R3_MIDNIGHT_GEO
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              {config.enabledRules.R3_MIDNIGHT_GEO ? 'Enabled' : 'Disabled'}
            </button>
          </div>
          <p className="text-xs text-slate-600">{RULE_METADATA.R3_MIDNIGHT_GEO.description}</p>
          <div className="pt-2 border-t border-slate-100">
            <label className="block text-xs text-slate-700">
              <div className="flex justify-between mb-1">
                <span>Midnight Minimum Amount (23:30–01:00 UTC)</span>
                <span className="font-mono font-semibold tabular-nums">${config.midnightMinAmount}</span>
              </div>
              <input
                type="range"
                min={100}
                max={600}
                step={20}
                value={config.midnightMinAmount}
                onChange={(e) =>
                  onChangeConfig({ ...config, midnightMinAmount: Number(e.target.value) })
                }
                className="w-full accent-blue-700"
              />
            </label>
          </div>
        </div>

        {/* R4: Duplicate Structuring */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">{RULE_METADATA.R4_DUPLICATE_STRUCT.layer}</div>
              <h2 className="text-sm font-semibold text-slate-900 mt-0.5">
                04. {RULE_METADATA.R4_DUPLICATE_STRUCT.name}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => toggleRule('R4_DUPLICATE_STRUCT')}
              className={`px-3 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                config.enabledRules.R4_DUPLICATE_STRUCT
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              {config.enabledRules.R4_DUPLICATE_STRUCT ? 'Enabled' : 'Disabled'}
            </button>
          </div>
          <p className="text-xs text-slate-600">{RULE_METADATA.R4_DUPLICATE_STRUCT.description}</p>
          <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <label className="block text-xs text-slate-700">
              <div className="flex justify-between mb-1">
                <span>LAG Window</span>
                <span className="font-mono font-semibold tabular-nums">{config.duplicateWindowSec}s</span>
              </div>
              <input
                type="range"
                min={30}
                max={300}
                step={15}
                value={config.duplicateWindowSec}
                onChange={(e) =>
                  onChangeConfig({ ...config, duplicateWindowSec: Number(e.target.value) })
                }
                className="w-full accent-blue-700"
              />
            </label>
            <label className="block text-xs text-slate-700">
              <div className="mb-1">Exact Retry Handling</div>
              <select
                value={config.duplicateHandling}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    duplicateHandling: e.target.value as RuleConfig['duplicateHandling'],
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
              >
                <option value="flag_structuring">Keep & Flag Rapid Retries</option>
                <option value="drop_exact">Deduplicate Exact Retries (&lt;=15s)</option>
              </select>
            </label>
          </div>
        </div>
      </section>

      {/* Flagged vs Labelled Fraud Performance Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Rule Performance vs. Labelled Fraud Ground Truth
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            Ensemble Precision {fmtPct(metrics.precision)} · Recall {fmtPct(metrics.recall)} · F1 {fmtPct(metrics.f1Score)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4">Rule</th>
                <th className="py-2.5 px-4">Implementation Layer</th>
                <th className="py-2.5 px-4 text-right">Flagged</th>
                <th className="py-2.5 px-4 text-right">TP</th>
                <th className="py-2.5 px-4 text-right">FP</th>
                <th className="py-2.5 px-4 text-right">FN</th>
                <th className="py-2.5 px-4 text-right">Precision</th>
                <th className="py-2.5 px-4 text-right">Recall</th>
                <th className="py-2.5 px-4 text-right">F1 Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ruleSummaries.map((r) => (
                <tr key={r.ruleId} className="h-10 hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium text-slate-900">{r.ruleName}</td>
                  <td className="px-4 py-2 text-slate-600">{r.layer}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{r.flaggedCount}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">{r.tp}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-amber-700">{r.fp}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-red-700">{r.fn}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtPct(r.precision)}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtPct(r.recall)}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold">{fmtPct(r.f1Score)}</td>
                </tr>
              ))}
              <tr className="h-10 bg-slate-50 font-semibold text-slate-900">
                <td className="px-4 py-2">Combined 4-Rule Ensemble</td>
                <td className="px-4 py-2 text-slate-600 font-normal">Union (Any Rule Fires)</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums">{metrics.flaggedCount}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700">{metrics.tp}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums text-amber-700">{metrics.fp}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums text-red-700">{metrics.fn}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtPct(metrics.precision)}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtPct(metrics.recall)}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums">{fmtPct(metrics.f1Score)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Midnight Rollover Edge-Case Verification */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Midnight Boundary Edge-Case Verification (23:50 → 00:10 UTC)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Verifies monotonic epoch LAG deltas and rolling velocity across date rollovers without resetting at 00:00
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4">Tx ID</th>
                <th className="py-2.5 px-4">Card ID</th>
                <th className="py-2.5 px-4">Timestamp (UTC)</th>
                <th className="py-2.5 px-4 text-right">LAG Elapsed (sec)</th>
                <th className="py-2.5 px-4 text-right">Rolling 10m Count</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {midnightEdgeCases.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500">
                    No cross-midnight card sequences detected in current dataset.
                  </td>
                </tr>
              ) : (
                midnightEdgeCases.map((tx) => (
                  <tr
                    key={tx.transactionId}
                    onClick={() => onSelectTransaction(tx)}
                    className="h-10 hover:bg-blue-50/40 cursor-pointer"
                  >
                    <td className="px-4 py-2 font-mono text-slate-900">{tx.transactionId}</td>
                    <td className="px-4 py-2 font-mono text-slate-700">{tx.cardId}</td>
                    <td className="px-4 py-2 font-mono tabular-nums text-slate-700">
                      {tx.txTimestamp.replace('T', ' ').replace('Z', '')}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700 font-medium">
                      +{tx.secondsSincePrevCardTx ?? 0}s
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold">
                      {tx.rollingWindowTxCount} tx
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      ${tx.amountUsd.toFixed(2)}
                    </td>
                    <td className="px-4 py-2 font-mono">
                      {tx.confusionClass} · {tx.isFlagged ? 'Flagged' : 'Clear'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
