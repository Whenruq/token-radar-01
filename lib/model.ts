// Token Launch Radar — model radar-4.
//
// Radar-4 adds what a point estimate hides: an uncertainty band from the
// dispersion of live peers' log multiples in the protocol's category, a
// confidence score from how much evidence backed the row, the break-even
// implied value at which the farm plan stops losing money, a watchlist
// flag, a 0-100 signal reading aid, and a category calibration table so
// the reader can see every multiple the board used and its peer count.
//
// Ranks pre-token protocols by an implied token value derived only from the
// sealed snapshot: TVL x category multiple x growth x maturity x token odds.
//
// - Category multiple: geometric mean of live peers' mcap/TVL in the same
//   category, shrunk in log space toward the global geometric mean with a
//   prior of K=2 pseudo-samples, clamped to [0.05, 4]. Categories with no
//   live peer fall back to the global mean; every row says which source it
//   used and how many samples backed it.
// - Growth: 7-day TVL change clamped to [-50%, +100%], weighted 0.6.
// - Maturity: 0.55 for a newborn protocol rising linearly to 1.00 at four
//   years (1,460 days) of tracked history; unknown age counts as newborn.
// - Token odds: the share of snapshot protocols in the same age bucket that
//   already record a token, clamped to [0.05, 0.95]. Older protocols have
//   had more chances to launch, so the odds rise with age.
//
// Lanes: a protocol with a token recorded is "live". A pre-token protocol
// is "ranked" when it is not a wrapped/staked/bridged product or a versioned
// sibling (the house watchlist's own exclusions) and either sits on the
// house watchlist or below the house TVL floor. Above the floor the house
// list already vetted parent products out, so only its names are ranked.
// Everything else is "set aside".

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export const MULTIPLE_CLAMP: [number, number] = [0.05, 4];
export const SHRINK_PRIOR = 2;
export const GROWTH_WEIGHT = 0.6;
export const GROWTH_CLAMP: [number, number] = [-50, 100];
export const MATURITY_FLOOR = 0.55;
export const MATURITY_SATURATE_DAYS = 1460;
export const ODDS_CLAMP: [number, number] = [0.05, 0.95];

const DAY_MS = 86_400_000;

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

export function ageDays(p: Protocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  const start = Date.parse(p.listed_at + 'T00:00:00Z');
  const end = Date.parse(asOf + 'T00:00:00Z');
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

export function hasToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** True when the protocol reads as a wrapped/staked/bridged product of a
 * token that already trades, or a versioned sibling of one. */
export function isProductOfLiveToken(p: Protocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return true;
  return false;
}

export type Lane = 'ranked' | 'live' | 'set-aside';

export function laneOf(p: Protocol, watchlist: Set<string>, floorUsd: number): Lane {
  if (hasToken(p)) return 'live';
  if (isProductOfLiveToken(p)) return 'set-aside';
  if (watchlist.has(p.slug) || p.tvl_usd < floorUsd) return 'ranked';
  return 'set-aside';
}

export interface MultipleTable {
  globalGeoMean: number;
  globalLogStdev: number;
  byCategory: Map<string, number[]>;
}

function logStdev(logs: number[]): number {
  if (logs.length < 2) return 1.2;
  const mean = logs.reduce((a, b) => a + b, 0) / logs.length;
  const variance = logs.reduce((a, b) => a + (b - mean) ** 2, 0) / logs.length;
  return Math.sqrt(variance);
}

export function buildMultiples(live: Protocol[]): MultipleTable {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of live) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const logMultiple = Math.log(p.mcap_usd / p.tvl_usd);
    all.push(logMultiple);
    const key = p.category ?? '(none)';
    const arr = byCategory.get(key);
    if (arr) arr.push(logMultiple);
    else byCategory.set(key, [logMultiple]);
  }
  const globalGeoMean = all.length
    ? Math.exp(all.reduce((a, b) => a + b, 0) / all.length)
    : 1;
  return { globalGeoMean, globalLogStdev: logStdev(all), byCategory };
}

export type MultipleSource = 'category' | 'shrunk' | 'global';

export interface MultipleResult {
  multiple: number;
  source: MultipleSource;
  samples: number;
  /** Multiplicative uncertainty band: implied value / band to x band.
   * From the category peers' log-multiple dispersion, blended toward the
   * global dispersion when the category has few peers, capped so one wild
   * category cannot claim a 100x range. */
  band: number;
}

export function multipleFor(table: MultipleTable, category: string | null): MultipleResult {
  const logs = table.byCategory.get(category ?? '(none)') ?? [];
  const n = logs.length;
  const shrunk = Math.exp(
    (logs.reduce((a, b) => a + b, 0) + SHRINK_PRIOR * Math.log(table.globalGeoMean)) /
      (n + SHRINK_PRIOR),
  );
  const dispersion =
    (n * logStdev(logs) + SHRINK_PRIOR * table.globalLogStdev) / (n + SHRINK_PRIOR);
  return {
    multiple: clamp(shrunk, MULTIPLE_CLAMP[0], MULTIPLE_CLAMP[1]),
    source: n === 0 ? 'global' : n < 3 ? 'shrunk' : 'category',
    samples: n,
    // Half the log dispersion: a typical range, not the full spread the
    // held-out test measures (median |log error| 1.38 on this snapshot).
    band: Math.exp(clamp(0.5 * dispersion, 0.2, 0.85)),
  };
}

export type AgeBucket = '<1y' | '1-2y' | '2-3y' | '3-4y' | '4y+' | 'unknown';

export function ageBucket(days: number | null): AgeBucket {
  if (days === null) return 'unknown';
  if (days < 365) return '<1y';
  if (days < 730) return '1-2y';
  if (days < 1095) return '2-3y';
  if (days < 1460) return '3-4y';
  return '4y+';
}

export interface OddsTable {
  buckets: { bucket: AgeBucket; total: number; issued: number; odds: number }[];
  byBucket: Map<AgeBucket, number>;
}

export function buildOdds(protocols: Protocol[], asOf: string): OddsTable {
  const counts = new Map<AgeBucket, { total: number; issued: number }>();
  for (const p of protocols) {
    const b = ageBucket(ageDays(p, asOf));
    const c = counts.get(b) ?? { total: 0, issued: 0 };
    c.total += 1;
    if (hasToken(p)) c.issued += 1;
    counts.set(b, c);
  }
  const order: AgeBucket[] = ['<1y', '1-2y', '2-3y', '3-4y', '4y+', 'unknown'];
  const buckets = order.map((bucket) => {
    const c = counts.get(bucket) ?? { total: 0, issued: 0 };
    const odds = c.total ? clamp(c.issued / c.total, ODDS_CLAMP[0], ODDS_CLAMP[1]) : 0.5;
    return { bucket, total: c.total, issued: c.issued, odds };
  });
  return { buckets, byBucket: new Map(buckets.map((b) => [b.bucket, b.odds])) };
}

export function oddsFor(table: OddsTable, p: Protocol, asOf: string): number {
  return table.byBucket.get(ageBucket(ageDays(p, asOf))) ?? 0.5;
}

export function growthFor(p: Protocol): number {
  if (p.change_7d === null) return 1;
  return 1 + GROWTH_WEIGHT * (clamp(p.change_7d, GROWTH_CLAMP[0], GROWTH_CLAMP[1]) / 100);
}

export function maturityFor(p: Protocol, asOf: string): number {
  const days = ageDays(p, asOf);
  if (days === null) return MATURITY_FLOOR;
  return MATURITY_FLOOR + (1 - MATURITY_FLOOR) * (Math.min(days, MATURITY_SATURATE_DAYS) / MATURITY_SATURATE_DAYS);
}

export interface ImpliedResult {
  impliedUsd: number;
  impliedLowUsd: number;
  impliedHighUsd: number;
  band: number;
  /** 0-100: how much snapshot evidence backed this row. Peer count is
   * worth 50, a reported age 25, a reported 7-day change 25. */
  confidence: number;
  multiple: number;
  multipleSource: MultipleSource;
  multipleSamples: number;
  growth: number;
  maturity: number;
  odds: number;
  ageDays: number | null;
}

export function impliedFor(
  p: Protocol,
  multiples: MultipleTable,
  odds: OddsTable,
  asOf: string,
): ImpliedResult {
  const m = multipleFor(multiples, p.category);
  const growth = growthFor(p);
  const maturity = maturityFor(p, asOf);
  const o = oddsFor(odds, p, asOf);
  const raw = p.tvl_usd * m.multiple * growth * maturity * o;
  const confidence = Math.round(
    50 * Math.min(1, m.samples / 8) +
      (p.listed_at !== null ? 25 : 0) +
      (p.change_7d !== null ? 25 : 0),
  );
  return {
    impliedUsd: Math.max(1, Math.round(raw)),
    impliedLowUsd: Math.max(1, Math.round(raw / m.band)),
    impliedHighUsd: Math.max(1, Math.round(raw * m.band)),
    band: m.band,
    confidence,
    multiple: m.multiple,
    multipleSource: m.source,
    multipleSamples: m.samples,
    growth,
    maturity,
    odds: o,
    ageDays: ageDays(p, asOf),
  };
}

// ---------------------------------------------------------------------------
// Farm verdict: is farming this protocol worth an hour of your time?
//
// The plan is deliberately plain: deposit a small slice of the protocol's
// TVL (0.01%, between $100 and $2,500) for 14 days, spend about $19 on gas
// and about 1.7 hours of active work. If a token launches and 5% of the
// implied value is distributed across the wallets farming it, one wallet's
// expected share is 5% of implied value over the estimated wallet count.
// The wallet count grows with TVL at a 0.75 power: big protocols attract
// more farmers, but never in proportion to their size. Net of gas and the
// capital's opportunity cost at 5% APY, the plan's hourly rate decides:
// farm at $10/hour or better, thin down to break-even, skip below it.

export const AIRDROP_SHARE = 0.05;
export const PLAN_GAS_USD = 19;
export const PLAN_LOCK_DAYS = 14;
export const PLAN_ACTIVE_HOURS = 1.7;
export const CAPITAL_APY = 0.05;
export const FARM_THRESHOLD_PER_HOUR = 10;

export function walletsFor(p: Protocol): number {
  return clamp(300 * Math.pow(p.tvl_usd / 1e6, 0.75), 300, 500_000);
}

export function planCapitalUsd(p: Protocol): number {
  return clamp(p.tvl_usd * 0.0001, 100, 2500);
}

export type Verdict = 'farm' | 'thin' | 'skip';

export interface FarmResult {
  wallets: number;
  evUsd: number;
  capitalUsd: number;
  gasUsd: number;
  opportunityCostUsd: number;
  netUsd: number;
  netPerHour: number;
  verdict: Verdict;
  /** Implied value at which the plan exactly breaks even, and at which
   * it clears the $10/hour farm threshold. */
  breakEvenImpliedUsd: number;
  farmImpliedUsd: number;
  /** Most gas the plan can spend and still break even. */
  maxGasUsd: number;
}

export function farmFor(p: Protocol, impliedUsd: number): FarmResult {
  const wallets = walletsFor(p);
  const evUsd = (AIRDROP_SHARE * impliedUsd) / wallets;
  const capitalUsd = planCapitalUsd(p);
  const opportunityCostUsd = capitalUsd * CAPITAL_APY * (PLAN_LOCK_DAYS / 365);
  const netUsd = evUsd - PLAN_GAS_USD - opportunityCostUsd;
  const netPerHour = netUsd / PLAN_ACTIVE_HOURS;
  const verdict: Verdict =
    netPerHour >= FARM_THRESHOLD_PER_HOUR ? 'farm' : netPerHour >= 0 ? 'thin' : 'skip';
  const impliedPerEvDollar = wallets / AIRDROP_SHARE;
  return {
    wallets,
    evUsd,
    capitalUsd,
    gasUsd: PLAN_GAS_USD,
    opportunityCostUsd,
    netUsd,
    netPerHour,
    verdict,
    breakEvenImpliedUsd: Math.round(
      (PLAN_GAS_USD + opportunityCostUsd) * impliedPerEvDollar,
    ),
    farmImpliedUsd: Math.round(
      (PLAN_GAS_USD + opportunityCostUsd + FARM_THRESHOLD_PER_HOUR * PLAN_ACTIVE_HOURS) *
        impliedPerEvDollar,
    ),
    maxGasUsd: Math.round((evUsd - opportunityCostUsd) * 100) / 100,
  };
}

function money(x: number): string {
  if (Math.abs(x) >= 1e9) return '$' + (x / 1e9).toFixed(2) + 'B';
  if (Math.abs(x) >= 1e6) return '$' + (x / 1e6).toFixed(1) + 'M';
  if (Math.abs(x) >= 1e3) return '$' + (x / 1e3).toFixed(1) + 'k';
  return '$' + x.toFixed(0);
}

function signedMoney(x: number): string {
  return (x < 0 ? '-$' : '$') + Math.abs(x).toFixed(0);
}

/** Concrete steps to farm one protocol, priced with the plan's own costs. */
export function farmStepsFor(p: Protocol, farm: FarmResult): string[] {
  const firstChain = p.chains[0] ?? 'its main chain';
  const chainList = p.chains.slice(0, 4).join(', ');
  const steps: string[] = [
    `Create a fresh wallet and fund it on ${firstChain}; set aside about ${money(farm.gasUsd)} for gas across the whole ${p.name} plan.`,
    `Deposit ${money(farm.capitalUsd)} into ${p.name} (${p.category ?? 'uncategorised'}) and leave it in place for ${PLAN_LOCK_DAYS} days; at 5% APY the locked capital costs about ${money(farm.opportunityCostUsd)}.`,
    `Use ${p.name} like a real user for those two weeks: a transaction every few days, not one deposit and silence.`,
  ];
  if (p.chains.length > 1) {
    steps.push(
      `${p.name} runs on ${p.chains.length} chains (${chainList}${p.chains.length > 4 ? ', and more' : ''}); bridge once and repeat the deposit on a second chain to widen the activity footprint.`,
    );
  }
  steps.push(
    `Keep the same wallet through any points, season or snapshot announcement; check eligibility with it before moving funds.`,
    `The maths at this size: if 5% of the implied value is shared across roughly ${Math.round(farm.wallets).toLocaleString('en-US')} farming wallets, one wallet expects about ${money(farm.evUsd)}; net of gas and capital cost that is ${signedMoney(farm.netPerHour)}/hour over ~${PLAN_ACTIVE_HOURS} active hours, a ${farm.verdict} verdict.`,
    `Break-even check before spending: this plan needs an implied value of at least ${money(farm.breakEvenImpliedUsd)} to cover its costs and ${money(farm.farmImpliedUsd)} to clear $10/hour; it can spend at most ${money(Math.max(0, farm.maxGasUsd))} on gas before the expected share is gone, so skip weeks when ${firstChain} gas runs hot.`,
  );
  return steps;
}

// ---------------------------------------------------------------------------
// Held-out test: does the multiple model predict live protocols it never
// saw? Two-fold cross-validation over the 128 live protocols with a market
// cap, split by slug order parity. Each fold fits category multiples on the
// train half only and predicts the test half's mcap/TVL. The shipped
// (shrunk) rule is compared with the previous rule: a flat category mean
// for categories with at least three samples, else a flat 0.2138 global
// multiple for everything else.

export interface HeldOutScore {
  medianAbsLogError: number;
  medianRatio: number;
  within2xShare: number;
  n: number;
}

export interface HeldOutResult {
  shrunk: HeldOutScore;
  previous: HeldOutScore;
  liveCount: number;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function scorePredictions(pairs: { pred: number; actual: number }[]): HeldOutScore {
  const ratios = pairs.map((x) => x.pred / x.actual);
  return {
    medianAbsLogError: median(ratios.map((r) => Math.abs(Math.log(r)))),
    medianRatio: median(ratios),
    within2xShare: ratios.filter((r) => r >= 0.5 && r <= 2).length / ratios.length,
    n: pairs.length,
  };
}

export function heldOutTest(live: Protocol[]): HeldOutResult {
  const usable = live.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const shrunkPairs: { pred: number; actual: number }[] = [];
  const previousPairs: { pred: number; actual: number }[] = [];
  for (let fold = 0; fold < 2; fold++) {
    const train = usable.filter((_, i) => i % 2 !== fold);
    const test = usable.filter((_, i) => i % 2 === fold);
    const table = buildMultiples(train);
    for (const p of test) {
      const actual = (p.mcap_usd as number) / p.tvl_usd;
      shrunkPairs.push({ pred: multipleFor(table, p.category).multiple, actual });
      const logs = table.byCategory.get(p.category ?? '(none)') ?? [];
      const previous =
        logs.length >= 3
          ? clamp(
              Math.exp(logs.reduce((a, b) => a + b, 0) / logs.length),
              MULTIPLE_CLAMP[0],
              MULTIPLE_CLAMP[1],
            )
          : 0.2138;
      previousPairs.push({ pred: previous, actual });
    }
  }
  return {
    shrunk: scorePredictions(shrunkPairs),
    previous: scorePredictions(previousPairs),
    liveCount: usable.length,
  };
}

// ---------------------------------------------------------------------------
// The board.

export interface BoardRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  rank: number;
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  multiple: number;
  multiple_source: MultipleSource;
  multiple_samples: number;
  growth: number;
  maturity: number;
  odds: number;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  band: number;
  confidence: number;
  watchlist: boolean;
  signal: number;
  break_even_implied_usd: number;
  farm_implied_usd: number;
  max_gas_usd: number;
  wallets: number;
  ev_usd: number;
  capital_usd: number;
  net_per_hour: number;
  verdict: Verdict;
  farm_steps: string[];
}

export interface Board {
  as_of: string;
  source: string;
  floor_usd: number;
  counts: { protocols: number; watchlist: number; ranked: number; live: number; setAside: number; belowFloor: number };
  totalImpliedUsd: number;
  globalGeoMeanMultiple: number;
  oddsBuckets: OddsTable['buckets'];
  heldOut: HeldOutResult;
  verdictCounts: Record<Verdict, number>;
  /** Every category the board priced: live peers behind its multiple,
   * the shrunk multiple itself, and how many ranked rows use it. */
  categoryTable: { category: string; peers: number; multiple: number; ranked: number }[];
  rows: BoardRow[];
}

export function buildBoard(snapshot: Snapshot): Board {
  const watchlist = new Set(snapshot.watchlist);
  const live = snapshot.protocols.filter(hasToken);
  const multiples = buildMultiples(live);
  const odds = buildOdds(snapshot.protocols, snapshot.as_of);

  const lanes = { ranked: 0, live: 0, setAside: 0 };
  const rankedProtocols: Protocol[] = [];
  for (const p of snapshot.protocols) {
    const lane = laneOf(p, watchlist, snapshot.floor_usd);
    if (lane === 'ranked') {
      lanes.ranked += 1;
      rankedProtocols.push(p);
    } else if (lane === 'live') {
      lanes.live += 1;
    } else {
      lanes.setAside += 1;
    }
  }

  const scored = rankedProtocols.map((p) => {
    const imp = impliedFor(p, multiples, odds, snapshot.as_of);
    const farm = farmFor(p, imp.impliedUsd);
    return { p, imp, farm };
  });
  scored.sort((a, b) => b.imp.impliedUsd - a.imp.impliedUsd || (a.p.slug < b.p.slug ? -1 : 1));

  const verdictCounts: Record<Verdict, number> = { farm: 0, thin: 0, skip: 0 };
  const logImplied = scored.map(({ imp }) => Math.log(Math.max(1, imp.impliedUsd)));
  const logMin = Math.min(...logImplied);
  const logSpan = Math.max(0.0001, Math.max(...logImplied) - logMin);
  const rows: BoardRow[] = scored.map(({ p, imp, farm }, i) => {
    verdictCounts[farm.verdict] += 1;
    return {
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      rank: i + 1,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: imp.ageDays,
      multiple: imp.multiple,
      multiple_source: imp.multipleSource,
      multiple_samples: imp.multipleSamples,
      growth: imp.growth,
      maturity: imp.maturity,
      odds: imp.odds,
      implied_value_usd: imp.impliedUsd,
      implied_low_usd: imp.impliedLowUsd,
      implied_high_usd: imp.impliedHighUsd,
      band: imp.band,
      confidence: imp.confidence,
      watchlist: watchlist.has(p.slug),
      signal: Math.round(
        60 * ((logImplied[i] - logMin) / logSpan) +
          20 * imp.odds +
          20 * clamp((imp.growth - 0.7) / 0.6, 0, 1),
      ),
      break_even_implied_usd: farm.breakEvenImpliedUsd,
      farm_implied_usd: farm.farmImpliedUsd,
      max_gas_usd: farm.maxGasUsd,
      wallets: farm.wallets,
      ev_usd: farm.evUsd,
      capital_usd: farm.capitalUsd,
      net_per_hour: farm.netPerHour,
      verdict: farm.verdict,
      farm_steps: farmStepsFor(p, farm),
    };
  });

  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    counts: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      ranked: lanes.ranked,
      live: lanes.live,
      setAside: lanes.setAside,
      belowFloor: rows.filter((r) => r.tvl_usd < snapshot.floor_usd).length,
    },
    totalImpliedUsd: rows.reduce((a, r) => a + r.implied_value_usd, 0),
    globalGeoMeanMultiple: multiples.globalGeoMean,
    oddsBuckets: odds.buckets,
    heldOut: heldOutTest(live),
    verdictCounts,
    categoryTable: (() => {
      const rankedByCategory = new Map<string, number>();
      for (const r of rows) {
        const key = r.category ?? '(none)';
        rankedByCategory.set(key, (rankedByCategory.get(key) ?? 0) + 1);
      }
      return [...rankedByCategory.entries()]
        .map(([category, ranked]) => {
          const m = multipleFor(multiples, category === '(none)' ? null : category);
          return { category, peers: m.samples, multiple: m.multiple, ranked };
        })
        .sort((a, b) => b.ranked - a.ranked || (a.category < b.category ? -1 : 1));
    })(),
    rows,
  };
}
