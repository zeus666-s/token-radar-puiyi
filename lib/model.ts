// The token radar ranks protocols whose snapshot records carry no token identifier. Every watchlist
// slug is included, and the board may add other eligible protocols below the watchlist floor.
// Live-token protocols are kept apart and shown with their observed values.
//
// Implied value is an estimate of market capitalisation conditional on issuance. A ridge regression
// is trained on snapshot protocols with a positive recorded market cap, using log TVL, tracked age,
// seven-day growth and category; the candidate's log estimate is exponentiated and bounded by the gate.
// Five deterministic held-out folds and a shuffled-target control are included for auditability.
// No protocol name is special-cased.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The fitted market-cap model's fixed training settings. */
export interface ModelConstants {
  growth_floor: number;
  growth_cap: number;
  /** Ridge penalty on non-intercept regression coefficients. */
  ridge: number;
  /** Deterministic full-fit training passes. */
  fit_epochs: number;
  /** Deterministic five-fold held-out evaluation passes per fold. */
  cv_epochs: number;
  /** Minimum count before a category receives its own one-hot feature. */
  min_category_rows: number;
  /** Log-market-cap bounds used to keep extreme predictions within the board gate. */
  log_mcap_floor: number;
  log_mcap_cap: number;
}

export const MODEL: ModelConstants = {
  growth_floor: -60,
  growth_cap: 120,
  ridge: 0.15,
  fit_epochs: 1200,
  cv_epochs: 600,
  min_category_rows: 12,
  log_mcap_floor: 0,
  log_mcap_cap: Math.log(100_000_000_000_000),
};

export const MODEL_VERSION = 'radar-4 · cohort-fit';

/** Labels for the farm-plan playbook, matched from snapshot category strings. */
const CATEGORY_BANDS: Array<{ match: string[]; note: string }> = [
  { match: ['liquid staking', 'liquid restaking', 'restaked'], note: 'staking receipt' },
  { match: ['dex', 'decentralized exchange'], note: 'exchange fee stream' },
  { match: ['perpetual', 'derivative', 'options'], note: 'perps fee stream' },
  { match: ['lending', 'cdp', 'collateral'], note: 'lending spread' },
  { match: ['rwa', 'real world'], note: 'RWA issuance' },
  { match: ['yield', 'leveraged farm', 'farm'], note: 'yield aggregator' },
  { match: ['oracle'], note: 'data feed' },
  { match: ['prediction'], note: 'prediction market' },
  { match: ['stable', 'synthetic'], note: 'stable asset' },
  { match: ['insurance'], note: 'cover writer' },
  { match: ['launchpad', 'incubator'], note: 'launchpad' },
  { match: ['index', 'etf'], note: 'index product' },
  { match: ['curator', 'allocator', 'risk'], note: 'risk curator' },
  { match: ['gaming', 'metaverse', 'nft'], note: 'gaming demand' },
  { match: ['bridge', 'canonical'], note: 'bridge toll' },
];

/** The playbook a category falls in, or neutral research guidance when none matches. */
export function bandFor(category: string | null): { note: string } {
  const c = (category ?? '').toLowerCase();
  for (const band of CATEGORY_BANDS) {
    if (band.match.some((m) => c.includes(m))) return band;
  }
  return { note: 'general' };
}

/** Board-row ceiling from RULES.txt; preserve every watchlist row before filling the remaining slots. */
export const MAX_BOARD_ROWS = 4_000;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    predicted_log_mcap: number;
    band: string;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view, preserving the board's exact ranking and farm steps. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  predicted_log_mcap: number;
  band: string;
  farm_steps: string[];
}

/** A token-identifier-recorded protocol; market cap may still be absent from the snapshot. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  symbol: string | null;
}

/** A tokenless snapshot record set aside by the explicit candidate rules. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  reason: string;
}

/** Everything the dashboard renders: ranked candidates, traded-token records and exclusions. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  model_diagnostics: FittedMarketCapModel['diagnostics'];
  snapshot_size: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  excluded_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Numeric and categorical terms used by the fitted snapshot model. */
export interface FittedMarketCapModel {
  categories: string[];
  means: number[];
  scales: number[];
  weights: number[];
  targetMean: number;
  targetScale: number;
  diagnostics: {
    records: number;
    tradedTokens: number;
    folds: number;
    rmse_log: number;
    baseline_rmse_log: number;
    r_squared: number;
    shuffled_rmse_log: number;
  };
}

/** A scored protocol row; implied value is a market-cap estimate, not launch odds. */
export interface Score {
  implied: number;
  predictedLogMcap: number;
  age: number | null;
  band: string;
}

function featureCategory(snapshot: Snapshot, minimum: number): string[] {
  const counts = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const c = p.category ?? 'Unknown';
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, n]) => n >= minimum).map(([c]) => c).sort();
}

function rawFeatures(p: SnapshotProtocol, asOf: string, categories: string[], model: ModelConstants): number[] {
  const age = ageDays(asOf, p.listed_at) ?? 365;
  const c = p.category ?? 'Unknown';
  const growth = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0))) / 100;
  return [
    1,
    Math.log10(Math.max(1, p.tvl_usd)),
    Math.log1p(Math.max(0, age) / 365),
    growth,
    ...categories.map((x) => c === x ? 1 : 0),
    categories.includes(c) ? 0 : 1,
  ];
}

function standardize(raw: number[][], fitIds: number[] = raw.map((_, i) => i)): { x: number[][]; means: number[]; scales: number[] } {
  const n = fitIds.length;
  const width = raw[0]?.length ?? 0;
  const means = Array(width).fill(0) as number[];
  const scales = Array(width).fill(1) as number[];
  // Standardize only numeric features, using the training partition only.
  for (let j = 1; j <= 3; j++) {
    means[j] = fitIds.reduce((a, i) => a + raw[i]![j]!, 0) / n;
    const variance = fitIds.reduce((a, i) => a + (raw[i]![j]! - means[j]!) ** 2, 0) / n;
    scales[j] = Math.sqrt(variance) || 1;
  }
  const x = raw.map((r) => r.map((v, j) => j >= 1 && j <= 3 ? (v - means[j]!) / scales[j]! : v));
  return { x, means, scales };
}

interface RegressionFit { weights: number[]; targetMean: number; targetScale: number }

function trainRegression(x: number[][], y: number[], ids: number[], epochs: number, ridge: number): RegressionFit {
  const width = x[0]?.length ?? 0;
  const w = Array(width).fill(0) as number[];
  const targetMean = ids.reduce((a, i) => a + y[i]!, 0) / Math.max(1, ids.length);
  const targetScale = Math.sqrt(ids.reduce((a, i) => a + (y[i]! - targetMean) ** 2, 0) / Math.max(1, ids.length)) || 1;
  if (!ids.length) return { weights: w, targetMean: 0, targetScale: 1 };
  const lr = 0.035;
  for (let epoch = 0; epoch < epochs; epoch++) {
    const grad = Array(width).fill(0) as number[];
    for (const i of ids) {
      let pred = 0;
      for (let j = 0; j < width; j++) pred += w[j]! * x[i]![j]!;
      const err = pred - (y[i]! - targetMean) / targetScale;
      for (let j = 0; j < width; j++) grad[j] += err * x[i]![j]!;
    }
    for (let j = 0; j < width; j++) w[j] -= lr * (grad[j]! / ids.length + (j === 0 ? 0 : ridge * w[j]!));
  }
  return { weights: w, targetMean, targetScale };
}

function predictLog(x: number[], fit: RegressionFit): number {
  let normalized = 0;
  for (let j = 0; j < fit.weights.length; j++) normalized += x[j]! * fit.weights[j]!;
  return fit.targetMean + normalized * fit.targetScale;
}

function slugFold(slug: string, folds: number): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) h = Math.imul(h ^ slug.charCodeAt(i), 16777619) >>> 0;
  return h % folds;
}

/**
 * Fit log market-cap from records that actually carry a market cap. Validation is
 * out-of-fold; this estimates token value conditional on issuance and makes no
 * claim about whether or when a protocol will issue one.
 */
export function fitMarketCapModel(snapshot: Snapshot, model: ModelConstants = MODEL): FittedMarketCapModel {
  const categories = featureCategory(snapshot, model.min_category_rows);
  const raw = snapshot.protocols.map((p) => rawFeatures(p, snapshot.as_of, categories, model));
  const eligible = snapshot.protocols.map((p, i) => p.mcap_usd !== null && p.mcap_usd > 0 ? i : -1).filter((i) => i >= 0);
  if (eligible.length < 20) throw new Error(`Not enough positive market-cap observations to fit the value model: ${eligible.length}`);
  const y = snapshot.protocols.map((p) => Math.log(Math.max(1, p.mcap_usd ?? 1)));
  const folds = 5;
  const foldId = snapshot.protocols.map((p) => slugFold(p.slug, folds));
  const oof: Array<{ predicted: number; actual: number; baseline: number }> = [];
  for (let f = 0; f < folds; f++) {
    const train = eligible.filter((i) => foldId[i] !== f);
    const test = eligible.filter((i) => foldId[i] === f);
    const fold = standardize(raw, train);
    const fit = trainRegression(fold.x, y, train, model.cv_epochs, model.ridge);
    const foldBaseline = train.reduce((a, i) => a + y[i]!, 0) / train.length;
    for (const i of test) oof.push({ predicted: predictLog(fold.x[i]!, fit), actual: y[i]!, baseline: foldBaseline });
  }
  const baseline = eligible.reduce((a, i) => a + y[i]!, 0) / eligible.length;
  const squared = oof.reduce((a, r) => a + (r.predicted - r.actual) ** 2, 0);
  const rmse = Math.sqrt(squared / oof.length);
  const baselineSquared = oof.reduce((a, r) => a + (r.baseline - r.actual) ** 2, 0);
  const baselineRmse = Math.sqrt(baselineSquared / oof.length);
  const rSquared = 1 - squared / Math.max(1e-12, oof.reduce((a, r) => a + (r.actual - baseline) ** 2, 0));

  // Negative control: shuffle training targets with a fixed seed; test on untouched labels.
  const shuffled = [...y];
  let seed = 0x7f4a7c15;
  for (let i = eligible.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const a = eligible[i]!;
    const b = eligible[j]!;
    [shuffled[a], shuffled[b]] = [shuffled[b]!, shuffled[a]!];
  }
  const train0 = eligible.filter((i) => foldId[i] !== 0);
  const test0 = eligible.filter((i) => foldId[i] === 0);
  const foldZero = standardize(raw, train0);
  const permFit = trainRegression(foldZero.x, shuffled, train0, model.cv_epochs, model.ridge);
  const shuffledRmse = Math.sqrt(test0.reduce((a, i) => a + (predictLog(foldZero.x[i]!, permFit) - y[i]!) ** 2, 0) / test0.length);

  const full = standardize(raw, eligible);
  const fit = trainRegression(full.x, y, eligible, model.fit_epochs, model.ridge);
  return {
    categories, means: full.means, scales: full.scales,
    weights: fit.weights, targetMean: fit.targetMean, targetScale: fit.targetScale,
    diagnostics: {
      records: snapshot.protocols.length,
      tradedTokens: eligible.length,
      folds,
      rmse_log: rmse,
      baseline_rmse_log: baselineRmse,
      r_squared: rSquared,
      shuffled_rmse_log: shuffledRmse,
    },
  };
}

/** Estimate a log market cap from the snapshot's TVL, tracked age, growth and category. */
export function predictLogMarketCap(p: SnapshotProtocol, snapshot: Snapshot, fitted: FittedMarketCapModel, model: ModelConstants): number {
  const raw = rawFeatures(p, snapshot.as_of, fitted.categories, model);
  const x = raw.map((v, j) => j >= 1 && j <= 3 ? (v - fitted.means[j]!) / fitted.scales[j]! : v);
  return predictLog(x, { weights: fitted.weights, targetMean: fitted.targetMean, targetScale: fitted.targetScale });
}

/** Implied value is the fitted snapshot market-cap estimate; TVL, tracked age, growth and category are features. */
export function impliedValue(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  model: ModelConstants,
  fitted: FittedMarketCapModel,
): Score {
  const age = ageDays(snapshot.as_of, p.listed_at);
  const band = bandFor(p.category);
  const predictedLogMcap = predictLogMarketCap(p, snapshot, fitted, model);
  const adjustedLog = Math.min(model.log_mcap_cap, Math.max(model.log_mcap_floor, predictedLogMcap));
  const implied = Math.max(1, Math.round(Math.exp(adjustedLog)));
  return { implied, predictedLogMcap, age, band: band.note };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

const EXCHANGE_PREFIXES = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** Why a tokenless row should not be ranked as an independent launch candidate. */
export function candidateExclusionReason(p: SnapshotProtocol): string | null {
  if (!isPreToken(p)) return 'A token identifier is recorded';
  const category = (p.category ?? '').trim().toLowerCase();
  if (category === 'cex') return 'Centralized-exchange record; not an independent protocol token-launch candidate.';
  if (category === 'bridge' || category === 'canonical bridge') return 'Bridge record; the snapshot cannot establish that it is an independent protocol launch candidate.';
  if (category === 'liquid staking' || category === 'liquid restaking' || category === 'restaked btc') return 'Staking or restaking receipt product; set aside from independent token candidates.';
  const words = p.name.toLowerCase().split(/[^a-z0-9]+/);
  if (words.some((w) => w === 'wrapped' || w === 'staked' || w === 'staking')) return 'Name marks a wrapped or staked product, not an independent protocol token.';
  if (VERSIONED.test(p.name)) return 'Name ends in a version marker; the snapshot cannot establish an independent token launch.';
  const lower = p.name.toLowerCase();
  if (EXCHANGE_PREFIXES.some((name) => lower.startsWith(name))) return 'Name begins with a centralized exchange name.';
  return null;
}

/** A candidate is tokenless and does not match the snapshot's explicit exclusion rules. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && candidateExclusionReason(p) === null;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL, fitted: FittedMarketCapModel = fitMarketCapModel(snapshot, model)): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Rank every eligible tokenless protocol outside the official watchlist as an additional candidate.
  // The watchlist is a floor, not a ceiling; all official watchlist rows remain protected above this cap.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, Math.max(0, MAX_BOARD_ROWS - chosen.size));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({
    p,
    s: impliedValue(p, snapshot, model, fitted),
  }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      predicted_log_mcap: s.predictedLogMcap,
      band: s.band,
      age_days: s.age,
    },
    farm_steps: farmSteps(p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Capital tier derived from TVL. The dashboard labels it as an example budget, not a threshold. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** A bounded holding horizon based on protocol age, not an alleged snapshot schedule. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Route research by product category; do not pretend every protocol has the same deposit action. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lending') || c.includes('cdp') || c.includes('collateral')) return `Review ${n}'s borrow markets on ${chain}; if the official UI is live, supply a small amount of supported collateral and record the receipt.`;
  if (c.includes('dex') || c.includes('decentralized exchange')) return `Review ${n}'s official pools on ${chain}; if liquidity incentives are published, add a small, balanced position and record both assets.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Read ${n}'s risk and fee docs on ${chain}; use a test market first, then make one minimal hedged position only if the product is active.`;
  if (c.includes('bridge') || c.includes('canonical')) return `Check ${n}'s official supported routes to ${chain}; move a small test amount and verify both source and destination receipts.`;
  if (c.includes('staking') || c.includes('restak')) return `Check ${n}'s supported assets and unstaking terms on ${chain}; test with the minimum stake and save the receipt token.`;
  if (c.includes('yield') || c.includes('farm')) return `Compare ${n}'s vault strategy and withdrawal rules on ${chain}; start at the minimum size and track the vault share token.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Inspect ${n}'s active vaults, curator and risk parameters on ${chain}; deposit only after independently reviewing the vault and exit path.`;
  if (c.includes('stable') || c.includes('synthetic')) return `Read ${n}'s collateral and redemption rules on ${chain}; test mint/redeem with the smallest supported amount and record both receipts.`;
  if (c.includes('rwa') || c.includes('real world')) return `Check ${n}'s eligibility and jurisdiction terms first; if eligible, test the smallest subscription on ${chain} and save the position receipt.`;
  if (c.includes('prediction')) return `Review ${n}'s market resolution rules on ${chain}; use a small test position only on a market with clear settlement terms.`;
  if (c.includes('insurance')) return `Read ${n}'s coverage exclusions and claims process on ${chain}; inspect an active policy before buying the minimum cover.`;
  return `Read ${n}'s docs and official app links; identify a live, reversible action on ${chain} before committing funds.`;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Check the protocol's official documentation before proceeding.`;
  return s;
}

/** The first observed chain, or explicit neutral text when the snapshot has none. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'a supported chain';
}

/**
 * A protocol-specific research plan, not an airdrop promise. Every action is
 * conditional on a live official interface and reversible at the smallest size.
 * Capital values are budget examples derived from the protocol's TVL tier.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const band = bandFor(p.category);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Open ${p.name}'s official documentation and verify the app URL, supported chain (${chain}) and whether the product is active; the snapshot only confirms tracking, not an available app.`,
      cost: 'no on-chain cost',
      time: '10 minutes',
    },
    {
      text: `Check the category-specific mechanics (${band.note}), supported assets, fees, withdrawal path and any published points terms before acting; do not infer an airdrop from a missing token record.`,
      cost: 'no on-chain cost',
      time: '10–20 minutes',
    },
    {
      text: `${action} Example capital tier: $${capital}; this is a sizing example from TVL, not a minimum or a recommendation.`,
      cost: `up to $${capital} example capital, plus the chain's actual quoted transaction fees`,
      time: '15–30 minutes if the official product is active',
    },
    {
      text: `Save the transaction hash, position receipt, date and fees; verify the action in the official app and on the chain explorer before repeating it.`,
      cost: 'no extra cost beyond the transaction already sent',
      time: '5 minutes',
    },
    {
      text: `Review the position weekly for up to ${hold} days, checking current fees, incentives and exit liquidity; close it immediately if the official terms change or the exit path degrades.`,
      cost: `capital remains exposed only while you choose to keep the position open`,
      time: `5 minutes weekly, up to ${hold} days`,
    },
    {
      text: `At the end of the review period, follow the documented withdrawal or redemption path, reconcile returned assets and record the final net fees; claim rewards only from the protocol's official interface.`,
      cost: 'actual withdrawal fees shown by the chain at execution',
      time: '10–20 minutes',
    },
  ];
}


/** All snapshot protocols carrying token identifiers, market-cap records first. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      symbol: p.symbol,
    }));
}

/** Every tokenless protocol not ranked, with the exact rule that set it aside. */
export function excludedRows(snapshot: Snapshot, rankedSlugs: Set<string>): ExcludedRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && !rankedSlugs.has(p.slug))
    .map((p) => {
      const shapeReason = candidateExclusionReason(p);
      const reason = shapeReason ?? 'Beyond the board row cap.';
      return { slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, reason };
    })
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    predicted_log_mcap: row.model.predicted_log_mcap,
    band: row.model.band,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const fitted = fitMarketCapModel(snapshot, model);
  const board = buildBoard(snapshot, model, fitted);
  const live = liveRows(snapshot);
  const excluded = excludedRows(snapshot, new Set(board.map((r) => r.slug)));
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    model_diagnostics: fitted.diagnostics,
    snapshot_size: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    excluded_size: excluded.length,
    rows: board.map(radarRow),
    live,
    excluded,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
