import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  EnrichedTransaction,
  EvaluationMetrics,
  RuleConfig,
  RuleMetricSummary,
  SlicerFilters,
} from '../types/fraud';

function fmtPct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function fmtUsd(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function exportPowerBiDashboardPdf(params: {
  filteredRows: EnrichedTransaction[];
  metrics: EvaluationMetrics;
  ruleSummaries: RuleMetricSummary[];
  slicers: SlicerFilters;
  config: RuleConfig;
  datasetLabel: string;
}): void {
  const { filteredRows, metrics, ruleSummaries, slicers, config, datasetLabel } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 32;
  const contentW = pageWidth - margin * 2;

  const drawFooter = (pageNum: number, totalPages: number) => {
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 28, pageWidth - margin, pageHeight - 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'CardGuard Fraud Intelligence · Power BI Flagged-Transaction Executive Output',
      margin,
      pageHeight - 15
    );
    doc.text(`Page ${pageNum} of ${totalPages}`, pageWidth - margin, pageHeight - 15, {
      align: 'right',
    });
  };

  // ============================================================================
  // PAGE 1: Executive KPIs, Hourly Fraud/Flagged Graph, Rule Chart & Matrix
  // ============================================================================
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 62, 'F');
  doc.setFillColor(29, 78, 216);
  doc.rect(0, 62, pageWidth, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('CardGuard Fraud Intelligence — Power BI Output Report', margin, 27);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  const generatedAt = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  doc.text(`Dataset: ${datasetLabel}   |   Exported: ${generatedAt}`, margin, 45);

  // Active Slicers Ribbon
  const activeSlicerList = [
    `Category: ${slicers.category}`,
    `Channel: ${slicers.channel}`,
    `Tier: ${slicers.cardTier}`,
    `Time Band: ${slicers.timeBand}`,
    `Rule: ${slicers.rule}`,
    `Outcome: ${slicers.confusionClass}`,
    `Flagged Only: ${slicers.flaggedOnly ? 'Yes' : 'No'}`,
  ].join('   ·   ');

  doc.setFillColor(241, 245, 249);
  doc.roundedRect(margin, 76, contentW, 22, 3, 3, 'F');
  doc.setTextColor(51, 65, 85);
  doc.setFontSize(8);
  doc.text(`Active Slicers: ${activeSlicerList}`, margin + 10, 90);

  // Executive KPI Strip (6 crisp cards)
  const kpis = [
    { label: 'Evaluated Tx', val: metrics.totalEvaluatedRows.toLocaleString(), sub: `Imbalance ${metrics.imbalanceRatio}:1`, accent: [15, 23, 42] as const },
    { label: 'Labelled Fraud', val: String(metrics.labelledFraudCount), sub: `${((metrics.labelledFraudCount / Math.max(1, metrics.totalEvaluatedRows)) * 100).toFixed(2)}% prevalence`, accent: [220, 38, 38] as const },
    { label: 'Flagged Alerts', val: metrics.flaggedCount.toLocaleString(), sub: `TP ${metrics.tp} · FP ${metrics.fp}`, accent: [29, 78, 216] as const },
    { label: 'Precision', val: fmtPct(metrics.precision), sub: 'TP / Flagged', accent: [22, 163, 74] as const },
    { label: 'Recall', val: fmtPct(metrics.recall), sub: `Missed FN: ${metrics.fn}`, accent: [15, 23, 42] as const },
    { label: 'Fraud Prevented', val: fmtUsd(metrics.fraudPreventedUsd), sub: `F1 Score ${fmtPct(metrics.f1Score)}`, accent: [22, 163, 74] as const },
  ];

  const cardGap = 8;
  const cardW = (contentW - cardGap * 5) / 6;
  kpis.forEach((k, idx) => {
    const x = margin + idx * (cardW + cardGap);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, 108, cardW, 52, 4, 4, 'FD');
    doc.setFillColor(k.accent[0], k.accent[1], k.accent[2]);
    doc.rect(x, 108, cardW, 2.5, 'F');

    doc.setTextColor(100, 116, 139);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(k.label, x + 9, 124);
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text(k.val, x + 9, 141);
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.text(k.sub, x + 9, 153);
  });

  // --------------------------------------------------------------------------
  // GRAPH 1 (Left): 24-Hour Flagged vs. Labelled Fraud Vector Bar Chart
  // --------------------------------------------------------------------------
  const chart1X = margin;
  const chart1Y = 174;
  const chart1W = 455;
  const chart1H = 195;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(chart1X, chart1Y, chart1W, chart1H, 4, 4, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Hourly Flagged Alerts vs. Labelled Fraud (UTC)', chart1X + 12, chart1Y + 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Shaded zones mark midnight boundary rollover hours (23:00 and 00:00)', chart1X + 12, chart1Y + 30);

  // Legend
  doc.setFillColor(29, 78, 216);
  doc.rect(chart1X + chart1W - 128, chart1Y + 11, 7, 7, 'F');
  doc.setTextColor(51, 65, 85);
  doc.text('Flagged', chart1X + chart1W - 118, chart1Y + 17);
  doc.setFillColor(220, 38, 38);
  doc.rect(chart1X + chart1W - 72, chart1Y + 11, 7, 7, 'F');
  doc.text('Labelled Fraud', chart1X + chart1W - 62, chart1Y + 17);

  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    flagged: 0,
    labelled: 0,
  }));
  filteredRows.forEach((r) => {
    const b = hourly[r.hourOfDay];
    if (b) {
      if (r.isFlagged) b.flagged++;
      if (r.isFraudLabelled === 1) b.labelled++;
    }
  });
  const maxBarVal = Math.max(4, ...hourly.map((b) => Math.max(b.flagged, b.labelled)));

  const plotX = chart1X + 34;
  const plotY = chart1Y + 42;
  const plotW = chart1W - 48;
  const plotH = 122;

  // Horizontal Gridlines & Y-Axis Ticks
  for (let t = 0; t <= 4; t++) {
    const val = Math.round((maxBarVal * (4 - t)) / 4);
    const y = plotY + (plotH * t) / 4;
    doc.setDrawColor(241, 245, 249);
    doc.line(plotX, y, plotX + plotW, y);
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(String(val), plotX - 6, y + 2.5, { align: 'right' });
  }

  const slotW = plotW / 24;
  hourly.forEach((b, i) => {
    const x0 = plotX + i * slotW;
    if (i === 0 || i === 23) {
      doc.setFillColor(254, 243, 199); // soft amber midnight highlight
      doc.rect(x0 + 0.5, plotY, slotW - 1, plotH, 'F');
    }
    const fH = (b.flagged / maxBarVal) * plotH;
    const lH = (b.labelled / maxBarVal) * plotH;
    const barW = Math.max(3, (slotW - 4) / 2);

    if (fH > 0) {
      doc.setFillColor(29, 78, 216);
      doc.rect(x0 + 2, plotY + plotH - fH, barW, fH, 'F');
    }
    if (lH > 0) {
      doc.setFillColor(220, 38, 38);
      doc.rect(x0 + 2 + barW + 0.5, plotY + plotH - lH, barW, lH, 'F');
    }

    doc.setFontSize(6.5);
    doc.setTextColor(i === 0 || i === 23 ? 180 : 100, i === 0 || i === 23 ? 83 : 116, i === 0 || i === 23 ? 9 : 139);
    doc.text(String(i).padStart(2, '0'), x0 + slotW / 2, plotY + plotH + 11, { align: 'center' });
  });
  doc.setDrawColor(203, 213, 225);
  doc.line(plotX, plotY + plotH, plotX + plotW, plotY + plotH);

  // --------------------------------------------------------------------------
  // GRAPH 2 (Right): Rule Precision vs. Recall Horizontal Bar Chart
  // --------------------------------------------------------------------------
  const chart2X = chart1X + chart1W + 14;
  const chart2Y = chart1Y;
  const chart2W = contentW - chart1W - 14;
  const chart2H = 195;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(chart2X, chart2Y, chart2W, chart2H, 4, 4, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Rule Precision vs. Recall Comparison', chart2X + 12, chart2Y + 18);

  // Legend
  doc.setFillColor(29, 78, 216);
  doc.rect(chart2X + 12, chart2Y + 26, 7, 6, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Precision', chart2X + 22, chart2Y + 31.5);
  doc.setFillColor(22, 163, 74);
  doc.rect(chart2X + 70, chart2Y + 26, 7, 6, 'F');
  doc.text('Recall', chart2X + 80, chart2Y + 31.5);

  const barMaxW = chart2W - 115;
  ruleSummaries.forEach((r, idx) => {
    const ry = chart2Y + 48 + idx * 34;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(`${r.shortName} (${r.flaggedCount} flagged)`, chart2X + 12, ry);

    // Precision Bar
    doc.setFillColor(241, 245, 249);
    doc.rect(chart2X + 12, ry + 5, barMaxW, 6, 'F');
    doc.setFillColor(29, 78, 216);
    doc.rect(chart2X + 12, ry + 5, Math.max(2, r.precision * barMaxW), 6, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(51, 65, 85);
    doc.text(`P: ${fmtPct(r.precision)}`, chart2X + 18 + barMaxW, ry + 10);

    // Recall Bar
    doc.setFillColor(241, 245, 249);
    doc.rect(chart2X + 12, ry + 14, barMaxW, 6, 'F');
    doc.setFillColor(22, 163, 74);
    doc.rect(chart2X + 12, ry + 14, Math.max(2, r.recall * barMaxW), 6, 'F');
    doc.text(`R: ${fmtPct(r.recall)}`, chart2X + 18 + barMaxW, ry + 19);
  });

  // --------------------------------------------------------------------------
  // BOTTOM ROW: Visual 2x2 Confusion Matrix + Category Risk Horizontal Chart
  // --------------------------------------------------------------------------
  const row2Y = 383;
  const cmW = 310;
  const row2H = 170;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, row2Y, cmW, row2H, 4, 4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Confusion Matrix (Flagged vs. Labelled)', margin + 12, row2Y + 18);

  const cmCells = [
    { x: 0, y: 0, title: 'True Positive (TP)', count: metrics.tp, amt: fmtUsd(metrics.fraudPreventedUsd), bg: [236, 253, 245] as const, border: [167, 243, 208] as const, text: [6, 95, 70] as const },
    { x: 1, y: 0, title: 'False Positive (FP)', count: metrics.fp, amt: fmtUsd(metrics.falseAlarmVolumeUsd), bg: [255, 251, 235] as const, border: [253, 230, 138] as const, text: [146, 64, 14] as const },
    { x: 0, y: 1, title: 'False Negative (FN)', count: metrics.fn, amt: fmtUsd(metrics.missedFraudUsd), bg: [254, 242, 242] as const, border: [254, 202, 202] as const, text: [153, 27, 27] as const },
    { x: 1, y: 1, title: 'True Negative (TN)', count: metrics.tn, amt: 'Legitimate Cleared', bg: [248, 250, 252] as const, border: [226, 232, 240] as const, text: [51, 65, 85] as const },
  ];

  const cellW = (cmW - 34) / 2;
  const cellH = 60;
  cmCells.forEach((c) => {
    const cx = margin + 12 + c.x * (cellW + 10);
    const cy = row2Y + 30 + c.y * (cellH + 8);
    doc.setFillColor(c.bg[0], c.bg[1], c.bg[2]);
    doc.setDrawColor(c.border[0], c.border[1], c.border[2]);
    doc.roundedRect(cx, cy, cellW, cellH, 3, 3, 'FD');
    doc.setTextColor(c.text[0], c.text[1], c.text[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(c.title, cx + 8, cy + 15);
    doc.setFontSize(14);
    doc.text(c.count.toLocaleString(), cx + 8, cy + 35);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(c.amt, cx + 8, cy + 49);
  });

  // GRAPH 3 (Bottom Right): Merchant Category Flagged vs. Labelled Fraud Chart
  const catChartX = margin + cmW + 14;
  const catChartW = contentW - cmW - 14;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(catChartX, row2Y, catChartW, row2H, 4, 4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Merchant Category Exposure (Flagged vs. Labelled Fraud)', catChartX + 12, row2Y + 18);

  const catMap = new Map<string, { total: number; flagged: number; fraud: number; vol: number }>();
  filteredRows.forEach((r) => {
    const cur = catMap.get(r.merchantCategory) ?? { total: 0, flagged: 0, fraud: 0, vol: 0 };
    cur.total++;
    if (r.isFlagged) cur.flagged++;
    if (r.isFraudLabelled === 1) cur.fraud++;
    cur.vol += r.amountUsd;
    catMap.set(r.merchantCategory, cur);
  });
  const catEntries = Array.from(catMap.entries()).sort((a, b) => b[1].flagged - a[1].flagged);
  const maxCatCount = Math.max(4, ...catEntries.map(([, s]) => Math.max(s.flagged, s.fraud)));

  const catBarX = catChartX + 112;
  const catBarMaxW = catChartW - 185;
  catEntries.slice(0, 8).forEach(([cat, stats], idx) => {
    const cy = row2Y + 36 + idx * 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);
    doc.text(cat, catChartX + 12, cy + 6);

    const fW = (stats.flagged / maxCatCount) * catBarMaxW;
    const lW = (stats.fraud / maxCatCount) * catBarMaxW;

    doc.setFillColor(241, 245, 249);
    doc.rect(catBarX, cy - 1, catBarMaxW, 8, 'F');
    if (fW > 0) {
      doc.setFillColor(29, 78, 216);
      doc.rect(catBarX, cy - 1, fW, 4, 'F');
    }
    if (lW > 0) {
      doc.setFillColor(220, 38, 38);
      doc.rect(catBarX, cy + 3, lW, 4, 'F');
    }

    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(`Flag ${stats.flagged} · Fraud ${stats.fraud}`, catBarX + catBarMaxW + 8, cy + 6);
  });

  // ============================================================================
  // PAGE 2: Rule Evaluation Table, Category Table & Active Thresholds
  // ============================================================================
  doc.addPage();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 44, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Rule Evaluation Benchmarks & Merchant Category Summary', margin, 27);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Active Parameters: Velocity >= ${config.velocityLimit} tx / ${config.velocityWindowMin}m  ·  Z-Score >= ${config.zScoreCutoff}σ (${config.outlierMethod})  ·  Midnight >= $${config.midnightMinAmount}  ·  Duplicate <= ${config.duplicateWindowSec}s (${config.duplicateHandling})`,
    margin,
    62
  );

  autoTable(doc, {
    startY: 74,
    margin: { left: margin, right: margin },
    head: [['Fraud Rule', 'Stack Layer', 'Flagged', 'TP', 'FP', 'FN', 'Precision', 'Recall', 'F1 Score']],
    body: [
      ...ruleSummaries.map((r) => [
        r.ruleName,
        r.layer,
        String(r.flaggedCount),
        String(r.tp),
        String(r.fp),
        String(r.fn),
        fmtPct(r.precision),
        fmtPct(r.recall),
        fmtPct(r.f1Score),
      ]),
      [
        'Combined 4-Rule Ensemble',
        'Union (Any Rule Fires)',
        String(metrics.flaggedCount),
        String(metrics.tp),
        String(metrics.fp),
        String(metrics.fn),
        fmtPct(metrics.precision),
        fmtPct(metrics.recall),
        fmtPct(metrics.f1Score),
      ],
    ],
    styles: { fontSize: 8.5, cellPadding: 5 },
    headStyles: { fillColor: [29, 78, 216], textColor: 255 },
  });

  const nextY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 240) + 22;

  autoTable(doc, {
    startY: nextY,
    margin: { left: margin, right: margin },
    head: [['Merchant Category', 'Total Tx', 'Flagged Count', 'Labelled Fraud', 'Flag Rate', 'Total Volume ($)']],
    body: catEntries.map(([cat, stats]) => [
      cat,
      String(stats.total),
      String(stats.flagged),
      String(stats.fraud),
      fmtPct(stats.flagged / Math.max(1, stats.total)),
      fmtUsd(stats.vol),
    ]),
    styles: { fontSize: 8.5, cellPadding: 5 },
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
  });

  // ============================================================================
  // PAGE 3: Top Flagged & Priority Fraud Transactions Drill-Down Log
  // ============================================================================
  doc.addPage();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 44, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Flagged & Priority Fraud Transactions — Drill-Down Audit Log (Top 40)', margin, 27);

  const priorityRows = [...filteredRows]
    .filter((r) => r.isFlagged || r.isFraudLabelled === 1)
    .sort((a, b) => b.riskScore - a.riskScore || b.amountUsd - a.amountUsd)
    .slice(0, 40);

  autoTable(doc, {
    startY: 58,
    margin: { left: margin, right: margin },
    head: [
      [
        'Tx ID',
        'Card ID',
        'Timestamp (UTC)',
        'Category',
        'Channel',
        'Amount ($)',
        '10m Vel',
        'Z-Score',
        'Rules Triggered',
        'Label',
        'Outcome',
      ],
    ],
    body: priorityRows.map((r) => [
      r.transactionId,
      r.cardId,
      r.txTimestamp.replace('T', ' ').replace('Z', ''),
      r.merchantCategory,
      r.channel,
      fmtUsd(r.amountUsd),
      String(r.rollingWindowTxCount),
      `${r.categoryZScore.toFixed(2)}σ`,
      r.triggeredRules.join(', ') || 'None',
      r.isFraudLabelled === 1 ? 'Fraud' : 'Legit',
      r.confusionClass,
    ]),
    styles: { fontSize: 7.5, cellPadding: 3.5 },
    headStyles: { fillColor: [29, 78, 216], textColor: 255 },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 10) {
        const val = data.cell.raw;
        if (val === 'TP') data.cell.styles.textColor = [22, 163, 74];
        else if (val === 'FP') data.cell.styles.textColor = [217, 119, 6];
        else if (val === 'FN') data.cell.styles.textColor = [220, 38, 38];
      }
    },
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawFooter(p, totalPages);
  }

  doc.save('CardGuard_PowerBI_Fraud_Dashboard_Output.pdf');
}
