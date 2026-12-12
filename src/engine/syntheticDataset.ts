import {
  CardTier,
  Channel,
  MerchantCategory,
  RawTransaction,
  Region,
} from '../types/fraud';

function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CATEGORIES: Array<{
  category: MerchantCategory;
  mean: number;
  std: number;
  merchants: string[];
}> = [
  {
    category: 'Grocery',
    mean: 64,
    std: 32,
    merchants: ['FreshMart Market', 'GreenValley Foods', 'Metro Grocers', 'Harbor Superstore'],
  },
  {
    category: 'Dining',
    mean: 48,
    std: 28,
    merchants: ['Bistro Central', 'Sakura Kitchen', 'Cornerstone Cafe', 'Oakwood Grill'],
  },
  {
    category: 'Fuel & Transit',
    mean: 42,
    std: 18,
    merchants: ['Apex Petroleum', 'CityRail Transit', 'Highway Fuel #42', 'Metro Gas'],
  },
  {
    category: 'Digital Goods',
    mean: 38,
    std: 26,
    merchants: ['CloudStream Media', 'AppVault Store', 'PixelGames Hub', 'SoftLicense Direct'],
  },
  {
    category: 'Electronics',
    mean: 290,
    std: 165,
    merchants: ['VoltTech Electronics', 'CircuitHub Pro', 'OmniGadget Retail', 'MicroWave Devices'],
  },
  {
    category: 'Healthcare',
    mean: 118,
    std: 65,
    merchants: ['CarePlus Pharmacy', 'MedLine Diagnostics', 'WellCare Clinic', 'VitaHealth'],
  },
  {
    category: 'Travel & Airlines',
    mean: 410,
    std: 210,
    merchants: ['SkyBridge Airlines', 'Continental Rail', 'GrandStay Hotels', 'Horizon Car'],
  },
  {
    category: 'Luxury Retail',
    mean: 460,
    std: 245,
    merchants: ['Maison Lumiere', 'Aurelia Watches', 'Vogue Galleria', 'Sovereign Atelier'],
  },
];

const REGIONS: Region[] = [
  'North America',
  'Europe',
  'Asia-Pacific',
  'Latin America',
  'Middle East',
];

const CARD_TIERS: CardTier[] = ['Standard', 'Gold', 'Platinum', 'Corporate'];
const CHANNELS: Channel[] = ['POS', 'Online', 'ATM', 'Contactless'];

const FIRST_NAMES = [
  'Aarav', 'Elena', 'Marcus', 'Priya', 'Daniel', 'Sophia', 'Liam', 'Nadia',
  'Lucas', 'Hannah', 'Tariq', 'Claire', 'Mateo', 'Yuki', 'Noah', 'Amara',
];
const LAST_NAMES = [
  'Patel', 'Kowalski', 'Chen', 'Alvarez', 'Bennett', 'Nair', 'Lindqvist', 'Okafor',
  'Rossi', 'Tanaka', 'Mercer', 'Hassan', 'Silva', 'Moreau', 'Keller', 'Park',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUtcIso(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}Z`;
}

export function generateSyntheticDataset(seed = 202612): RawTransaction[] {
  const rng = createRng(seed);
  const baseEpoch = Date.UTC(2026, 10, 10, 0, 0, 0); // 2026-11-10T00:00:00Z
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  const cards = Array.from({ length: 180 }, (_, idx) => {
    const fn = FIRST_NAMES[Math.floor(rng() * FIRST_NAMES.length)];
    const ln = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
    const tierRoll = rng();
    const cardTier: CardTier =
      tierRoll < 0.52 ? 'Standard' : tierRoll < 0.78 ? 'Gold' : tierRoll < 0.93 ? 'Platinum' : 'Corporate';
    return {
      cardId: `CARD-${String(1001 + idx).padStart(4, '0')}`,
      cardTier,
      customerName: `${fn} ${ln}`,
      homeRegion: REGIONS[Math.floor(rng() * 3)], // Mostly NA, EU, APAC
    };
  });

  const rows: RawTransaction[] = [];
  let txSeq = 10001;

  const nextId = () => `TX-${txSeq++}`;

  // 1. Generate 2,410 baseline legitimate transactions (with realistic ~0.4% background noise)
  for (let i = 0; i < 2410; i++) {
    const card = cards[Math.floor(rng() * cards.length)];
    const catSpec = CATEGORIES[Math.floor(rng() * CATEGORIES.length)];
    const merchantName = catSpec.merchants[Math.floor(rng() * catSpec.merchants.length)];
    const merchantId = `MER-${catSpec.category.slice(0, 3).toUpperCase()}-${String(1 + (i % 12)).padStart(2, '0')}`;

    // Weighted hour distribution (daytime peak, quiet night)
    const dayOffset = Math.floor(rng() * 7) * 24 * 60 * 60 * 1000;
    const hourRoll = rng();
    let hour = 14;
    if (hourRoll < 0.06) {
      hour = Math.floor(rng() * 5); // 00-04
    } else if (hourRoll < 0.28) {
      hour = 7 + Math.floor(rng() * 5); // 07-11
    } else if (hourRoll < 0.72) {
      hour = 12 + Math.floor(rng() * 7); // 12-18
    } else {
      hour = 19 + Math.floor(rng() * 5); // 19-23
    }
    const minute = Math.floor(rng() * 60);
    const second = Math.floor(rng() * 60);
    const epochMs = baseEpoch + dayOffset + (hour * 3600 + minute * 60 + second) * 1000;

    // Log-normal-like amount around category mean
    const zRand = (rng() + rng() + rng() - 1.5) * 1.15;
    let amount = Math.max(4.5, Number((catSpec.mean + zRand * catSpec.std * 0.72).toFixed(2)));
    if (card.cardTier === 'Corporate') amount = Number((amount * 1.25).toFixed(2));

    const channel =
      catSpec.category === 'Digital Goods'
        ? 'Online'
        : CHANNELS[Math.floor(rng() * CHANNELS.length)];
    const isIntl = rng() < 0.07;
    const txRegion = isIntl ? REGIONS[Math.floor(rng() * REGIONS.length)] : card.homeRegion;

    rows.push({
      transactionId: nextId(),
      cardId: card.cardId,
      cardTier: card.cardTier,
      customerName: card.customerName,
      customerHomeRegion: card.homeRegion,
      merchantId,
      merchantName,
      merchantCategory: catSpec.category,
      txTimestamp: formatUtcIso(epochMs),
      amountUsd: amount,
      channel,
      txRegion,
      isInternational: isIntl && txRegion !== card.homeRegion,
      isFraudLabelled: 0,
      injectedDefect: null,
    });
  }

  // 2. Inject Midnight-Crossing Velocity Burst Fraud Scenarios (across 23:54 -> 00:05 UTC!)
  const midnightBursts = [
    { day: 1, startHour: 23, startMin: 53, cardIdx: 12, catIdx: 4, amounts: [480, 620, 790, 540] },
    { day: 2, startHour: 23, startMin: 55, cardIdx: 47, catIdx: 6, amounts: [920, 880, 1140, 760] },
    { day: 3, startHour: 23, startMin: 51, cardIdx: 88, catIdx: 7, amounts: [640, 710, 895] },
    { day: 4, startHour: 23, startMin: 56, cardIdx: 121, catIdx: 3, amounts: [310, 295, 340, 385] },
    { day: 5, startHour: 23, startMin: 54, cardIdx: 155, catIdx: 4, amounts: [520, 610, 690] },
  ];

  midnightBursts.forEach((burst) => {
    const card = cards[burst.cardIdx];
    const catSpec = CATEGORIES[burst.catIdx];
    const startMs =
      baseEpoch +
      burst.day * 24 * 3600 * 1000 +
      (burst.startHour * 3600 + burst.startMin * 60 + 18) * 1000;

    burst.amounts.forEach((amt, idx) => {
      const txMs = startMs + idx * 175 * 1000; // ~2.9 min apart -> spans 23:53 to 00:03+
      rows.push({
        transactionId: nextId(),
        cardId: card.cardId,
        cardTier: card.cardTier,
        customerName: card.customerName,
        customerHomeRegion: card.homeRegion,
        merchantId: `MER-${catSpec.category.slice(0, 3).toUpperCase()}-99`,
        merchantName: catSpec.merchants[idx % catSpec.merchants.length],
        merchantCategory: catSpec.category,
        txTimestamp: formatUtcIso(txMs),
        amountUsd: amt,
        channel: idx % 2 === 0 ? 'Online' : 'ATM',
        txRegion: 'Middle East',
        isInternational: true,
        isFraudLabelled: 1,
        injectedDefect: 'midnight_burst',
      });
    });
  });

  // 3. Inject Daytime Card Velocity Bursts (10-min card-testing streaks)
  for (let b = 0; b < 5; b++) {
    const card = cards[20 + b * 19];
    const catSpec = CATEGORIES[3 + (b % 2)];
    const startMs = baseEpoch + (b + 1) * 24 * 3600 * 1000 + (14 * 3600 + 22 * 60) * 1000;
    const count = 3 + (b % 2);
    for (let k = 0; k < count; k++) {
      rows.push({
        transactionId: nextId(),
        cardId: card.cardId,
        cardTier: card.cardTier,
        customerName: card.customerName,
        customerHomeRegion: card.homeRegion,
        merchantId: `MER-VEL-${b + 1}`,
        merchantName: catSpec.merchants[k % catSpec.merchants.length],
        merchantCategory: catSpec.category,
        txTimestamp: formatUtcIso(startMs + k * 140 * 1000),
        amountUsd: Number((180 + k * 145 + rng() * 60).toFixed(2)),
        channel: 'Online',
        txRegion: 'Europe',
        isInternational: card.homeRegion !== 'Europe',
        isFraudLabelled: 1,
        injectedDefect: null,
      });
    }
  }

  // 4. Inject Extreme Amount Outliers (High Z-Score / IQR anomalies, mix of labelled fraud and false-positive corporate spend)
  for (let o = 0; o < 14; o++) {
    const card = cards[(o * 11 + 5) % cards.length];
    const catSpec = CATEGORIES[o % CATEGORIES.length];
    const txMs = baseEpoch + Math.floor(rng() * (sevenDaysMs - 3600 * 1000));
    const isActuallyFraud = o < 10 ? 1 : 0; // 4 legitimate high-ticket executive purchases (realistic FP)
    const mult = isActuallyFraud ? 6.5 + rng() * 4.5 : 4.2 + rng() * 1.4;
    rows.push({
      transactionId: nextId(),
      cardId: card.cardId,
      cardTier: isActuallyFraud ? card.cardTier : 'Corporate',
      customerName: card.customerName,
      customerHomeRegion: card.homeRegion,
      merchantId: `MER-OUT-${o + 1}`,
      merchantName: catSpec.merchants[0],
      merchantCategory: catSpec.category,
      txTimestamp: formatUtcIso(txMs),
      amountUsd: Number((catSpec.mean * mult).toFixed(2)),
      channel: isActuallyFraud ? 'Online' : 'POS',
      txRegion: isActuallyFraud ? 'Latin America' : card.homeRegion,
      isInternational: isActuallyFraud === 1,
      isFraudLabelled: isActuallyFraud,
      injectedDefect: null,
    });
  }

  // 5. Inject Near-Duplicate Split-Ticket Structuring Fraud Pairs (same card within 35-95s)
  for (let d = 0; d < 6; d++) {
    const card = cards[(d * 23 + 9) % cards.length];
    const catSpec = CATEGORIES[(d + 4) % CATEGORIES.length];
    const baseMs = baseEpoch + (d + 1) * 23 * 3600 * 1000 + 16 * 3600 * 1000;
    const baseAmt = Number((345 + d * 42).toFixed(2));
    rows.push({
      transactionId: nextId(),
      cardId: card.cardId,
      cardTier: card.cardTier,
      customerName: card.customerName,
      customerHomeRegion: card.homeRegion,
      merchantId: `MER-STR-${d + 1}`,
      merchantName: catSpec.merchants[0],
      merchantCategory: catSpec.category,
      txTimestamp: formatUtcIso(baseMs),
      amountUsd: baseAmt,
      channel: 'Online',
      txRegion: card.homeRegion,
      isInternational: false,
      isFraudLabelled: 1,
      injectedDefect: 'near_duplicate',
    });
    rows.push({
      transactionId: nextId(),
      cardId: card.cardId,
      cardTier: card.cardTier,
      customerName: card.customerName,
      customerHomeRegion: card.homeRegion,
      merchantId: `MER-STR-${d + 1}`,
      merchantName: catSpec.merchants[0],
      merchantCategory: catSpec.category,
      txTimestamp: formatUtcIso(baseMs + (42 + d * 7) * 1000),
      amountUsd: Number((baseAmt + 0.5).toFixed(2)),
      channel: 'Online',
      txRegion: card.homeRegion,
      isInternational: false,
      isFraudLabelled: 1,
      injectedDefect: 'near_duplicate',
    });
  }

  // 6. Inject 3 subtle "Stealth Fraud" transactions (low amount, daytime, single hit -> realistic FN cases)
  for (let s = 0; s < 3; s++) {
    const card = cards[140 + s];
    const catSpec = CATEGORIES[s];
    rows.push({
      transactionId: nextId(),
      cardId: card.cardId,
      cardTier: card.cardTier,
      customerName: card.customerName,
      customerHomeRegion: card.homeRegion,
      merchantId: `MER-STL-${s + 1}`,
      merchantName: catSpec.merchants[1],
      merchantCategory: catSpec.category,
      txTimestamp: formatUtcIso(baseEpoch + (s + 2) * 24 * 3600 * 1000 + 13 * 3600 * 1000),
      amountUsd: Number((catSpec.mean * 1.15).toFixed(2)),
      channel: 'POS',
      txRegion: card.homeRegion,
      isInternational: false,
      isFraudLabelled: 1,
      injectedDefect: null,
    });
  }

  // 7. Inject Exact Duplicate Gateway Retries (Data Quality Anomaly)
  const retryIndices = [14, 78, 132, 245, 389, 512, 690, 811, 954, 1120, 1305, 1510];
  retryIndices.forEach((srcIdx) => {
    const src = rows[srcIdx];
    if (src) {
      rows.push({
        ...src,
        transactionId: nextId(),
        txTimestamp: formatUtcIso(Date.parse(src.txTimestamp) + 4000), // 4s retry
        injectedDefect: 'exact_duplicate',
      });
    }
  });

  // 8. Inject 3 Negative/Zero Amount & 4 Missing Merchant Category rows (Data Quality Audit)
  rows.push({
    transactionId: nextId(),
    cardId: cards[4].cardId,
    cardTier: cards[4].cardTier,
    customerName: cards[4].customerName,
    customerHomeRegion: cards[4].homeRegion,
    merchantId: 'MER-ERR-01',
    merchantName: 'Metro Grocers',
    merchantCategory: 'Grocery',
    txTimestamp: formatUtcIso(baseEpoch + 48 * 3600 * 1000),
    amountUsd: -45.2,
    channel: 'POS',
    txRegion: cards[4].homeRegion,
    isInternational: false,
    isFraudLabelled: 0,
    injectedDefect: 'negative_amount',
  });
  rows.push({
    transactionId: nextId(),
    cardId: cards[19].cardId,
    cardTier: cards[19].cardTier,
    customerName: cards[19].customerName,
    customerHomeRegion: cards[19].homeRegion,
    merchantId: 'MER-ERR-02',
    merchantName: 'Apex Petroleum',
    merchantCategory: 'Fuel & Transit',
    txTimestamp: formatUtcIso(baseEpoch + 72 * 3600 * 1000),
    amountUsd: 0,
    channel: 'Contactless',
    txRegion: cards[19].homeRegion,
    isInternational: false,
    isFraudLabelled: 0,
    injectedDefect: 'negative_amount',
  });
  for (let m = 0; m < 4; m++) {
    const card = cards[30 + m];
    rows.push({
      transactionId: nextId(),
      cardId: card.cardId,
      cardTier: card.cardTier,
      customerName: card.customerName,
      customerHomeRegion: card.homeRegion,
      merchantId: `MER-UNK-${m + 1}`,
      merchantName: '',
      merchantCategory: '',
      txTimestamp: formatUtcIso(baseEpoch + (m + 1) * 30 * 3600 * 1000),
      amountUsd: Number((52 + m * 19).toFixed(2)),
      channel: 'Online',
      txRegion: card.homeRegion,
      isInternational: false,
      isFraudLabelled: 0,
      injectedDefect: 'missing_merchant',
    });
  }

  return rows.sort((a, b) => Date.parse(a.txTimestamp) - Date.parse(b.txTimestamp));
}

export function parseTransactionsCsv(csvText: string): {
  rows: RawTransaction[];
  warnings: string[];
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one transaction row.');
  }

  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
  const warnings: string[] = [];

  const idxOf = (candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const iId = idxOf(['transaction_id', 'tx_id', 'id']);
  const iCard = idxOf(['card_id', 'card', 'account_id']);
  const iAmt = idxOf(['amount_usd', 'amount', 'tx_amount']);
  const iTs = idxOf(['tx_timestamp', 'timestamp', 'time', 'date']);
  const iCat = idxOf(['merchant_category', 'category', 'mcc']);
  const iMerch = idxOf(['merchant_name', 'merchant']);
  const iChannel = idxOf(['channel', 'tx_channel']);
  const iTier = idxOf(['card_tier', 'tier']);
  const iRegion = idxOf(['tx_region', 'region', 'country']);
  const iIntl = idxOf(['is_international', 'international']);
  const iFraud = idxOf(['is_fraud_labelled', 'is_fraud', 'class', 'fraud']);

  if (iAmt === -1 || iFraud === -1) {
    throw new Error(
      'CSV must contain at least Amount (amount / amount_usd) and Fraud Label (is_fraud / is_fraud_labelled / class) columns.'
    );
  }

  const validCats: MerchantCategory[] = CATEGORIES.map((c) => c.category);
  const baseEpoch = Date.UTC(2026, 10, 10, 0, 0, 0);
  const parsed: RawTransaction[] = [];

  for (let r = 1; r < lines.length && parsed.length < 15000; r++) {
    const cols = lines[r].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const rawAmt = Number(cols[iAmt]);
    if (Number.isNaN(rawAmt)) {
      warnings.push(`Row ${r + 1}: non-numeric amount skipped.`);
      continue;
    }

    // Support both ISO timestamps and ULB-style elapsed seconds
    let isoTs = '';
    if (iTs !== -1 && cols[iTs]) {
      const numericSec = Number(cols[iTs]);
      if (!Number.isNaN(numericSec) && /^\d+(\.\d+)?$/.test(cols[iTs])) {
        isoTs = formatUtcIso(baseEpoch + Math.round(numericSec * 1000));
      } else {
        const ms = Date.parse(cols[iTs]);
        isoTs = Number.isNaN(ms) ? formatUtcIso(baseEpoch + r * 60000) : formatUtcIso(ms);
      }
    } else {
      isoTs = formatUtcIso(baseEpoch + r * 60000);
    }

    const rawCat = iCat !== -1 ? cols[iCat] : '';
    const matchedCat =
      validCats.find((c) => c.toLowerCase() === rawCat.toLowerCase()) ||
      (rawCat ? (rawCat as MerchantCategory) : 'Digital Goods');

    const rawChan = iChannel !== -1 ? cols[iChannel] : 'Online';
    const channel: Channel = CHANNELS.includes(rawChan as Channel)
      ? (rawChan as Channel)
      : 'Online';

    const rawTier = iTier !== -1 ? cols[iTier] : 'Standard';
    const cardTier: CardTier = CARD_TIERS.includes(rawTier as CardTier)
      ? (rawTier as CardTier)
      : 'Standard';

    const rawRegion = iRegion !== -1 ? cols[iRegion] : 'North America';
    const txRegion: Region = REGIONS.includes(rawRegion as Region)
      ? (rawRegion as Region)
      : 'North America';

    const fraudVal = cols[iFraud];
    const isFraudLabelled: 0 | 1 =
      fraudVal === '1' || fraudVal?.toLowerCase() === 'true' || fraudVal?.toLowerCase() === 'fraud'
        ? 1
        : 0;

    parsed.push({
      transactionId: iId !== -1 && cols[iId] ? cols[iId] : `CSV-${10000 + r}`,
      cardId: iCard !== -1 && cols[iCard] ? cols[iCard] : `CARD-${String(1001 + (r % 120)).padStart(4, '0')}`,
      cardTier,
      customerName: 'Imported Cardholder',
      customerHomeRegion: 'North America',
      merchantId: `MER-${String(1 + (r % 40)).padStart(2, '0')}`,
      merchantName: iMerch !== -1 && cols[iMerch] ? cols[iMerch] : `Merchant #${1 + (r % 40)}`,
      merchantCategory: matchedCat,
      txTimestamp: isoTs,
      amountUsd: rawAmt,
      channel,
      txRegion,
      isInternational:
        iIntl !== -1 ? cols[iIntl] === '1' || cols[iIntl]?.toLowerCase() === 'true' : false,
      isFraudLabelled,
      injectedDefect: null,
    });
  }

  if (parsed.length === 0) {
    throw new Error('No valid transaction rows could be parsed from the uploaded CSV.');
  }

  return { rows: parsed, warnings };
}
