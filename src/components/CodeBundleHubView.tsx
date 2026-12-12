import React, { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { ProjectDeliverableFile } from '../engine/artifactGenerator';

interface CodeBundleHubViewProps {
  files: ProjectDeliverableFile[];
}

const CATEGORIES: Array<ProjectDeliverableFile['category'] | 'ALL'> = [
  'ALL',
  'Python',
  'Oracle SQL',
  'Power BI',
  'Documentation',
  'Data CSV',
];

export const CodeBundleHubView: React.FC<CodeBundleHubViewProps> = ({ files }) => {
  const [selectedCategory, setSelectedCategory] = useState<ProjectDeliverableFile['category'] | 'ALL'>('ALL');
  const [selectedPath, setSelectedPath] = useState<string>(files[0]?.path ?? '');
  const [copied, setCopied] = useState(false);

  const visibleFiles = useMemo(
    () =>
      selectedCategory === 'ALL'
        ? files
        : files.filter((f) => f.category === selectedCategory),
    [files, selectedCategory]
  );

  const activeFile =
    visibleFiles.find((f) => f.path === selectedPath) ?? visibleFiles[0] ?? files[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownloadSingle = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'deliverable.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
          Python, Oracle SQL, Power BI & Documentation Explorer
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Inspect, copy, or download individual project scripts, notebooks, DAX measures, and documentation synced with your active thresholds
        </p>
      </section>

      {/* Category Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              selectedCategory === cat
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {cat === 'ALL' ? `All Artifacts (${files.length})` : cat}
          </button>
        ))}
      </div>

      {/* Split File List + Code Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
          {visibleFiles.map((f) => {
            const isSelected = activeFile?.path === f.path;
            return (
              <button
                key={f.path}
                type="button"
                onClick={() => setSelectedPath(f.path)}
                className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                  isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 truncate">
                    {f.title}
                  </span>
                  <span className="text-[11px] text-slate-500 shrink-0">{f.category}</span>
                </div>
                <div className="text-[11px] font-mono text-blue-700 mt-1 truncate">{f.path}</div>
                <div className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                  {f.description}
                </div>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          {activeFile && (
            <>
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-900">{activeFile.title}</div>
                  <div className="text-[11px] font-mono text-slate-500">{activeFile.path}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSingle}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download File
                  </button>
                </div>
              </div>
              <pre className="p-4 text-xs font-mono text-slate-800 bg-slate-50/40 overflow-x-auto max-h-[640px] leading-relaxed whitespace-pre">
                {activeFile.language === 'csv'
                  ? `${activeFile.content.split('\n').slice(0, 40).join('\n')}\n\n... (${activeFile.content.split('\n').length.toLocaleString()} total CSV lines — click Download File to save full CSV)`
                  : activeFile.content}
              </pre>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
