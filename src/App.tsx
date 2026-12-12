import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Database,
  FileCode2,
  FileDown,
  Menu,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {
  EnrichedTransaction,
  RawTransaction,
  RuleConfig,
  SlicerFilters,
} from './types/fraud';
import { generateSyntheticDataset, parseTransactionsCsv } from './engine/syntheticDataset';
import {
  DEFAULT_RULE_CONFIG,
  DEFAULT_SLICERS,
  applySlicers,
  computeMetricsForSubset,
  evaluateFraudPipeline,
} from './engine/fraudEngine';
import { buildProjectDeliverables } from './engine/artifactGenerator';
import { exportPowerBiDashboardPdf } from './engine/pdfExporter';
import { PowerBiDashboardView } from './components/PowerBiDashboardView';
import { RuleLabView } from './components/RuleLabView';
import { DataQualityView } from './components/DataQualityView';
import { StarSchemaView } from './components/StarSchemaView';
import { CodeBundleHubView } from './components/CodeBundleHubView';
import { TransactionAuditDrawer } from './components/TransactionAuditDrawer';

type WorkspaceTab = 'dashboard' | 'rules' | 'quality' | 'schema' | 'bundle';

const CONFIG_STORAGE_KEY = 'cardguard_rule_config_v1';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  breadcrumb: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Power BI Dashboard', breadcrumb: 'Power BI Dashboard', icon: BarChart3 },
  { id: 'rules', label: 'Rule Lab & Edge Cases', breadcrumb: 'Rule Lab & Edge Cases', icon: SlidersHorizontal },
  { id: 'quality', label: 'Data Quality Audit', breadcrumb: 'Data Quality Audit', icon: ShieldCheck },
  { id: 'schema', label: 'Star Schema & KPIs', breadcrumb: 'Star Schema & KPIs', icon: Database },
  { id: 'bundle', label: 'Code & Docs Hub', breadcrumb: 'Code & Docs Hub', icon: FileCode2 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [rawRows, setRawRows] = useState<RawTransaction[]>(() => generateSyntheticDataset(202612));
  const [datasetLabel, setDatasetLabel] = useState<string>('Synthetic Banking Feed (2,500+ tx)');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const [config, setConfig] = useState<RuleConfig>(() => {
    try {
      const saved = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (saved) return { ...DEFAULT_RULE_CONFIG, ...JSON.parse(saved) };
    } catch {
      // Ignore invalid local storage state
    }
    return DEFAULT_RULE_CONFIG;
  });

  const [slicers, setSlicers] = useState<SlicerFilters>(DEFAULT_SLICERS);
  const [selectedTx, setSelectedTx] = useState<EnrichedTransaction | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  const pipeline = useMemo(() => evaluateFraudPipeline(rawRows, config), [rawRows, config]);

  const filteredTransactions = useMemo(
    () => applySlicers(pipeline.transactions, slicers),
    [pipeline.transactions, slicers]
  );

  const filteredMetrics = useMemo(
    () => computeMetricsForSubset(filteredTransactions, pipeline.transactions.length),
    [filteredTransactions, pipeline.transactions.length]
  );

  const deliverableFiles = useMemo(
    () =>
      buildProjectDeliverables({
        rawRows,
        enrichedRows: pipeline.transactions,
        config,
        metrics: pipeline.metrics,
        ruleSummaries: pipeline.ruleSummaries,
        qualityReport: pipeline.qualityReport,
      }),
    [rawRows, pipeline, config]
  );

  const handleUpdateSlicers = (patch: Partial<SlicerFilters>) => {
    setSlicers((prev) => ({ ...prev, ...patch }));
  };

  const handleResetSlicers = () => setSlicers(DEFAULT_SLICERS);

  const handleExportPdf = () => {
    exportPowerBiDashboardPdf({
      filteredRows: filteredTransactions,
      metrics: filteredMetrics,
      ruleSummaries: pipeline.ruleSummaries,
      slicers,
      config,
      datasetLabel,
    });
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setUploadNotice(null);
    try {
      const text = await file.text();
      const { rows, warnings } = parseTransactionsCsv(text);
      setRawRows(rows);
      setDatasetLabel(`${file.name} (${rows.length.toLocaleString()} tx)`);
      setSlicers(DEFAULT_SLICERS);
      setSelectedTx(null);
      if (warnings.length > 0) {
        setUploadNotice(`Loaded ${rows.length} rows (${warnings.length} skipped).`);
      } else {
        setUploadNotice(`Loaded ${rows.length.toLocaleString()} transactions from ${file.name}.`);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to parse CSV file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleResetDataset = () => {
    setRawRows(generateSyntheticDataset(202612));
    setDatasetLabel('Synthetic Banking Feed (2,500+ tx)');
    setSlicers(DEFAULT_SLICERS);
    setSelectedTx(null);
    setUploadError(null);
    setUploadNotice(null);
  };

  const currentBreadcrumb =
    NAV_ITEMS.find((n) => n.id === activeTab)?.breadcrumb ?? 'Power BI Dashboard';

  return (
    <div className="min-h-screen flex bg-[#F4F6F9] text-slate-900">
      {/* Executive Deep Slate Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0F172A] text-slate-100 z-30">
        <div className="h-15 px-5 flex items-center border-b border-slate-800">
          <span className="text-lg font-bold tracking-tight text-white">CardGuard</span>
        </div>

        <nav className="flex-1 p-3.5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Dataset Controls in Sidebar Footer */}
        <div className="p-4 border-t border-slate-800 space-y-3 bg-slate-900/60">
          <div>
            <div className="text-[11px] font-medium text-slate-400">Active Dataset</div>
            <div className="text-xs font-medium text-slate-100 mt-0.5 truncate" title={datasetLabel}>
              {datasetLabel}
            </div>
            <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
              {pipeline.qualityReport.labelledFraudClean} fraud · {pipeline.qualityReport.classImbalanceRatio} ratio
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvUpload}
            className="hidden"
          />

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload CSV Dataset
            </button>
            {datasetLabel !== 'Synthetic Banking Feed (2,500+ tx)' && (
              <button
                type="button"
                onClick={handleResetDataset}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-700 rounded-md cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Restore Built-in Data
              </button>
            )}
          </div>

          {uploadError && (
            <p className="text-[11px] text-red-200 bg-red-950/70 border border-red-800 rounded p-2">
              {uploadError}
            </p>
          )}
          {uploadNotice && (
            <p className="text-[11px] text-emerald-200 bg-emerald-950/70 border border-emerald-800 rounded p-2">
              {uploadNotice}
            </p>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative w-64 max-w-full bg-[#0F172A] text-slate-100 h-full border-r border-slate-800 flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="text-lg font-bold tracking-tight text-white">CardGuard</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-md ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb left + Single Primary Action right */}
        <header className="h-15 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="hidden sm:inline">Credit Card Fraud Analytics</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">{currentBreadcrumb}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export Dashboard PDF
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <PowerBiDashboardView
              allTransactions={pipeline.transactions.filter((t) => !t.isDroppedByCleaning)}
              filteredTransactions={filteredTransactions}
              slicers={slicers}
              onUpdateSlicers={handleUpdateSlicers}
              onResetSlicers={handleResetSlicers}
              onExportPdf={handleExportPdf}
              onSelectTransaction={setSelectedTx}
            />
          )}

          {activeTab === 'rules' && (
            <RuleLabView
              config={config}
              onChangeConfig={setConfig}
              onResetConfig={() => setConfig(DEFAULT_RULE_CONFIG)}
              metrics={pipeline.metrics}
              ruleSummaries={pipeline.ruleSummaries}
              transactions={pipeline.transactions}
              onSelectTransaction={setSelectedTx}
            />
          )}

          {activeTab === 'quality' && (
            <DataQualityView
              report={pipeline.qualityReport}
              metrics={pipeline.metrics}
            />
          )}

          {activeTab === 'schema' && <StarSchemaView />}

          {activeTab === 'bundle' && (
            <CodeBundleHubView files={deliverableFiles} />
          )}
        </main>
      </div>

      {/* Cardholder Velocity & Audit Slide-Over */}
      <TransactionAuditDrawer
        transaction={selectedTx}
        allTransactions={pipeline.transactions}
        onClose={() => setSelectedTx(null)}
        onSelectTransaction={setSelectedTx}
      />
    </div>
  );
}
