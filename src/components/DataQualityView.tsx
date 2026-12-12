import React from 'react';
import { DataQualityReport, EvaluationMetrics } from '../types/fraud';

interface DataQualityViewProps {
  report: DataQualityReport;
  metrics: EvaluationMetrics;
}

export const DataQualityView: React.FC<DataQualityViewProps> = ({ report, metrics }) => {
  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
          Data-Quality & Class Imbalance Audit
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Automated profiling of imbalanced classes, duplicate gateway retries, midnight boundary crossings, and malformed amounts
        </p>
      </section>

      {/* Key Audit Figures */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Raw vs. Clean Records</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {report.cleanRowCount.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            From {report.rawRowCount.toLocaleString()} ingested
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Class Imbalance Ratio</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-amber-700 mt-1">
            {report.classImbalanceRatio}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {report.fraudPrevalencePct.toFixed(2)}% labelled fraud ({report.labelledFraudClean} cases)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Duplicate Anomalies</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {report.exactDuplicateCount + report.nearDuplicatePairCount}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {report.exactDuplicateCount} exact retries · {report.nearDuplicatePairCount} near pairs
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Midnight Edge Cases</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-blue-700 mt-1">
            {report.midnightBoundaryTxCount}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {report.midnightCrossingsCount} cross-date sequences
          </div>
        </div>
      </section>

      {/* Three Edge-Case Deep Dives */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">
            01. Imbalanced Classes ({report.classImbalanceRatio})
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            With only {report.fraudPrevalencePct.toFixed(2)}% positive fraud labels, a trivial model predicting all transactions legitimate would achieve{' '}
            <span className="font-mono font-semibold">
              {(100 - report.fraudPrevalencePct).toFixed(2)}%
            </span>{' '}
            accuracy while catching zero fraud. Accordingly, our pipeline optimizes and reports{' '}
            <span className="font-semibold">Precision ({(metrics.precision * 100).toFixed(1)}%)</span>,{' '}
            <span className="font-semibold">Recall ({(metrics.recall * 100).toFixed(1)}%)</span>, and{' '}
            <span className="font-semibold">F1 ({(metrics.f1Score * 100).toFixed(1)}%)</span>.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">
            02. Duplicate Transaction Stratification
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Payment feeds mix benign network retries (identical card, merchant, amount within 15s) with adversarial split-ticket structuring (30s–120s gaps). Oracle{' '}
            <span className="font-mono">ROW_NUMBER()</span> partitions exact 15s gateway retries ({report.exactDuplicateCount} rows) while Rule 4 isolates intentional structuring pairs ({report.nearDuplicatePairCount} pairs).
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">
            03. Midnight Time Boundary Handling
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Naive string-hour or daily-partitioned window checks reset at <span className="font-mono">00:00:00</span>, hiding multi-hit bursts between <span className="font-mono">23:50</span> and <span className="font-mono">00:10</span>. Both Python UTC epoch normalization and Oracle <span className="font-mono">RANGE BETWEEN INTERVAL &apos;10&apos; MINUTE PRECEDING</span> preserve continuous rolling counts across date boundaries.
          </p>
        </div>
      </section>

      {/* Quarantine & Cleaning Audit Log */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Sample Detected Data-Quality Defects & Resolutions
            </h2>
            <p className="text-xs text-slate-500">
              Non-positive amounts quarantined: {report.negativeOrZeroAmountCount} · Missing merchant fields imputed: {report.missingFieldCount}
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4">Tx ID</th>
                <th className="py-2.5 px-4">Card ID</th>
                <th className="py-2.5 px-4">Timestamp (UTC)</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4">Detected Issue</th>
                <th className="py-2.5 px-4">Cleaning Resolution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.sampleIssues.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No raw schema defects detected in the active dataset.
                  </td>
                </tr>
              ) : (
                report.sampleIssues.map((issue) => (
                  <tr key={`${issue.transactionId}-${issue.issueType}`} className="h-10">
                    <td className="px-4 py-2 font-mono text-slate-900">{issue.transactionId}</td>
                    <td className="px-4 py-2 font-mono text-slate-700">{issue.cardId}</td>
                    <td className="px-4 py-2 font-mono tabular-nums text-slate-600">
                      {issue.txTimestamp.replace('T', ' ').replace('Z', '')}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      ${issue.amountUsd.toFixed(2)}
                    </td>
                    <td className="px-4 py-2 text-amber-800 font-medium">{issue.issueType}</td>
                    <td className="px-4 py-2 text-slate-600">{issue.resolution}</td>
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
