import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { EnrichedTransaction, RULE_METADATA } from '../types/fraud';

interface TransactionAuditDrawerProps {
  transaction: EnrichedTransaction | null;
  allTransactions: EnrichedTransaction[];
  onClose: () => void;
  onSelectTransaction: (tx: EnrichedTransaction) => void;
}

export const TransactionAuditDrawer: React.FC<TransactionAuditDrawerProps> = ({
  transaction,
  allTransactions,
  onClose,
  onSelectTransaction,
}) => {
  const cardTimeline = useMemo(() => {
    if (!transaction) return [];
    return allTransactions
      .filter((t) => t.cardId === transaction.cardId && !t.isDroppedByCleaning)
      .sort((a, b) => a.epochMs - b.epochMs);
  }, [transaction, allTransactions]);

  if (!transaction) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[1px]">
      <div className="w-full max-w-xl bg-white h-full border-l border-slate-200 flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500">
              Cardholder Drill-Through · {transaction.cardId} · {transaction.cardTier}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
              Transaction {transaction.transactionId}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction audit drawer"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Core Transaction Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="text-xs text-slate-500">Amount (USD)</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                ${transaction.amountUsd.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Classification Outcome</div>
              <div className="text-lg font-semibold font-mono text-slate-900 mt-0.5">
                {transaction.confusionClass}{' '}
                <span className="text-xs font-sans font-normal text-slate-500">
                  ({transaction.isFraudLabelled === 1 ? 'Labelled Fraud' : 'Legitimate'})
                </span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">10-Min Window Count</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-blue-700 mt-0.5">
                {transaction.rollingWindowTxCount} tx
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Category Z-Score</div>
              <div className="text-sm font-mono tabular-nums text-slate-900 mt-0.5">
                {transaction.categoryZScore.toFixed(2)}σ (Mean ${transaction.categoryMean.toFixed(0)})
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">SQL LAG Elapsed</div>
              <div className="text-sm font-mono tabular-nums text-slate-900 mt-0.5">
                {transaction.secondsSincePrevCardTx !== null
                  ? `${transaction.secondsSincePrevCardTx}s`
                  : 'First Tx'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Channel & Region</div>
              <div className="text-sm text-slate-900 mt-0.5">
                {transaction.channel} · {transaction.txRegion}
              </div>
            </div>
          </div>

          {/* Rule Evaluation Breakdown */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">
              Rule Engine Evaluation
            </h3>
            {transaction.triggeredRules.length === 0 ? (
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md p-3">
                No fraud rules triggered for this authorization.
              </p>
            ) : (
              <div className="space-y-2">
                {transaction.triggeredRules.map((ruleId, i) => (
                  <div
                    key={ruleId}
                    className="p-3 rounded-md border border-slate-200 bg-slate-50/70"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">
                        {RULE_METADATA[ruleId].name}
                      </span>
                      <span className="text-slate-500">{RULE_METADATA[ruleId].layer}</span>
                    </div>
                    <p className="text-xs text-slate-700 mt-1">{transaction.ruleReasons[i]}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cardholder Chronological Velocity Timeline */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-1">
              Cardholder Chronological Velocity Sequence ({cardTimeline.length} tx)
            </h3>
            <p className="text-xs text-slate-500 mb-3">
              Demonstrates Oracle SQL LAG() and RANGE BETWEEN INTERVAL across midnight boundaries
            </p>
            <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
              {cardTimeline.map((item) => {
                const isSelected = item.transactionId === transaction.transactionId;
                return (
                  <button
                    key={item.transactionId}
                    type="button"
                    onClick={() => onSelectTransaction(item)}
                    className={`w-full text-left px-3 py-2.5 text-xs transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-medium text-slate-900">
                        {item.transactionId} · {item.txTimestamp.replace('T', ' ').replace('Z', '')}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        ${item.amountUsd.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                      <span>
                        {item.merchantName} ({item.merchantCategory})
                        {item.crossesMidnightFromPrev ? ' · Crossed Midnight' : ''}
                      </span>
                      <span className="font-mono tabular-nums">
                        Vel {item.rollingWindowTxCount} · {item.confusionClass}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
