import React from 'react';

const TABLES = [
  {
    name: 'DIM_CARDHOLDER',
    role: '1 : N',
    columns: [
      'PK card_key (NUMBER)',
      'UK card_id (VARCHAR2)',
      'card_tier (VARCHAR2)',
      'customer_name (VARCHAR2)',
      'home_region (VARCHAR2)',
    ],
  },
  {
    name: 'DIM_MERCHANT',
    role: '1 : N',
    columns: [
      'PK merchant_key (NUMBER)',
      'UK merchant_id (VARCHAR2)',
      'merchant_name (VARCHAR2)',
      'merchant_category (VARCHAR2)',
    ],
  },
  {
    name: 'DIM_TIME',
    role: '1 : N',
    columns: [
      'PK time_key (YYYYMMDDHH24)',
      'full_date (DATE)',
      'hour_of_day (NUMBER)',
      'time_band (VARCHAR2)',
      'is_midnight_window (NUMBER)',
    ],
  },
  {
    name: 'DIM_FRAUD_RULE',
    role: 'M : N Bridge',
    columns: [
      'PK rule_id (VARCHAR2)',
      'rule_name (VARCHAR2)',
      'rule_layer (VARCHAR2)',
      'threshold_summary (VARCHAR2)',
    ],
  },
];

export const StarSchemaView: React.FC = () => {
  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-2.5">
        <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
          Problem Statement, KPI Definitions & Oracle Star Schema
        </h1>
        <p className="text-sm text-slate-700 leading-relaxed max-w-4xl">
          Card issuers face severe class imbalance (&lt;2% fraud), payment gateway duplicate retries, and midnight date-boundary rollovers that break naive batch rules. This architecture unifies Python statistical cleaning, Oracle SQL sliding-window velocity checks, and a Power BI star-schema semantic model to compare rule-flagged alerts directly against labelled fraud ground truth.
        </p>
      </section>

      {/* Visual Star Schema Diagram with Relationship Connectors */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="mb-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Oracle Warehouse Star Schema Diagram
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Central FACT_TRANSACTIONS joined to four conformed dimensions and the rule-audit bridge table
          </p>
        </div>

        <div className="relative grid grid-cols-1 lg:grid-cols-11 gap-4 items-center">
          {/* Left Dimensions */}
          <div className="lg:col-span-3 space-y-4">
            {TABLES.slice(0, 2).map((tbl) => (
              <div key={tbl.name} className="border border-slate-200 rounded-md overflow-hidden bg-white">
                <div className="px-3.5 py-2 bg-slate-900 text-white flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold">{tbl.name}</span>
                  <span className="text-[11px] font-mono text-slate-300">{tbl.role}</span>
                </div>
                <ul className="p-3 space-y-1 text-xs font-mono text-slate-700">
                  {tbl.columns.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {/* Left Connector SVG */}
          <div className="hidden lg:flex lg:col-span-1 justify-center">
            <svg viewBox="0 0 60 220" className="w-full h-52 text-slate-400">
              <path d="M 0 50 L 30 50 L 30 110 L 60 110" fill="none" stroke="currentColor" strokeWidth="1.75" />
              <path d="M 0 170 L 30 170 L 30 110" fill="none" stroke="currentColor" strokeWidth="1.75" />
              <circle cx="56" cy="110" r="3" fill="#1D4ED8" />
            </svg>
          </div>

          {/* Center Fact Table */}
          <div className="lg:col-span-3 border-2 border-blue-700 rounded-md overflow-hidden bg-blue-50/20">
            <div className="px-4 py-2.5 bg-blue-700 text-white flex items-center justify-between">
              <span className="font-mono text-xs font-semibold">FACT_TRANSACTIONS</span>
              <span className="text-[11px] text-blue-100">Fact Grain</span>
            </div>
            <ul className="p-4 space-y-1.5 text-xs font-mono text-slate-800">
              <li className="font-semibold">PK transaction_id (VARCHAR2)</li>
              <li>FK card_key → DIM_CARDHOLDER</li>
              <li>FK merchant_key → DIM_MERCHANT</li>
              <li>FK time_key → DIM_TIME</li>
              <li>tx_timestamp (TIMESTAMP TZ)</li>
              <li>amount_usd (NUMBER 12,2)</li>
              <li>channel, tx_region, is_international</li>
              <li>seconds_since_prev_tx (LAG)</li>
              <li>rolling_10m_tx_count (RANGE)</li>
              <li>category_z_score, is_iqr_outlier</li>
              <li>is_flagged, is_fraud_labelled</li>
              <li>confusion_class (TP/FP/FN/TN)</li>
            </ul>
            <div className="px-4 py-2.5 bg-slate-100 border-t border-slate-200 text-[11px] font-mono text-slate-700">
              BRIDGE_TX_RULE_FLAGS (tx_id, rule_id)
            </div>
          </div>

          {/* Right Connector SVG */}
          <div className="hidden lg:flex lg:col-span-1 justify-center">
            <svg viewBox="0 0 60 220" className="w-full h-52 text-slate-400">
              <path d="M 0 110 L 30 110 L 30 50 L 60 50" fill="none" stroke="currentColor" strokeWidth="1.75" />
              <path d="M 30 110 L 30 170 L 60 170" fill="none" stroke="currentColor" strokeWidth="1.75" />
              <circle cx="4" cy="110" r="3" fill="#1D4ED8" />
            </svg>
          </div>

          {/* Right Dimensions */}
          <div className="lg:col-span-3 space-y-4">
            {TABLES.slice(2).map((tbl) => (
              <div key={tbl.name} className="border border-slate-200 rounded-md overflow-hidden bg-white">
                <div className="px-3.5 py-2 bg-slate-900 text-white flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold">{tbl.name}</span>
                  <span className="text-[11px] font-mono text-slate-300">{tbl.role}</span>
                </div>
                <ul className="p-3 space-y-1 text-xs font-mono text-slate-700">
                  {tbl.columns.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Formal KPI Definitions Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Formal Fraud Detection KPI Definitions
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4">KPI Name</th>
                <th className="py-2.5 px-4">Mathematical Formula</th>
                <th className="py-2.5 px-4">Banking Operations Meaning</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="h-10">
                <td className="px-4 py-2 font-medium text-slate-900">Precision</td>
                <td className="px-4 py-2 font-mono text-slate-700">TP / (TP + FP)</td>
                <td className="px-4 py-2 text-slate-600">
                  Proportion of flagged alerts that are genuine fraud; governs analyst review efficiency and customer friction.
                </td>
              </tr>
              <tr className="h-10">
                <td className="px-4 py-2 font-medium text-slate-900">Recall (Detection Rate)</td>
                <td className="px-4 py-2 font-mono text-slate-700">TP / (TP + FN)</td>
                <td className="px-4 py-2 text-slate-600">
                  Proportion of all labelled fraud intercepted by the rule ensemble before settlement.
                </td>
              </tr>
              <tr className="h-10">
                <td className="px-4 py-2 font-medium text-slate-900">F1 Score</td>
                <td className="px-4 py-2 font-mono text-slate-700">2 × (P × R) / (P + R)</td>
                <td className="px-4 py-2 text-slate-600">
                  Balanced performance metric resistant to severe class imbalance (&lt;2% fraud rate).
                </td>
              </tr>
              <tr className="h-10">
                <td className="px-4 py-2 font-medium text-slate-900">False Positive Rate</td>
                <td className="px-4 py-2 font-mono text-slate-700">FP / (FP + TN)</td>
                <td className="px-4 py-2 text-slate-600">
                  Share of legitimate authorizations falsely challenged or declined.
                </td>
              </tr>
              <tr className="h-10">
                <td className="px-4 py-2 font-medium text-slate-900">Fraud Loss Prevented ($)</td>
                <td className="px-4 py-2 font-mono text-slate-700">SUM(amount_usd WHERE TP)</td>
                <td className="px-4 py-2 text-slate-600">
                  Direct dollar loss saved by intercepting true-positive fraud alerts.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
