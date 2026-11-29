// Pre-token radar model. Every figure comes from the sealed snapshot; no name is special-cased.
// The board is a claim about relative value, not a prediction that a token will ever exist.

export interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: Protocol[]; watchlist: string[];
}
export interface Constants {
  base: number; growth_weight: number; growth_floor: number; growth_cap: number;
  patience_days: number; patience_floor: number; patience_span: number;
  breadth_bonus: number; breadth_cap: number; unknown_age_days: number;
  early_rows: number; live_rows: number;
}
export const MODEL: Constants = {
  base: 0.19, growth_weight: 0.85, growth_floor: -50, growth_cap: 100,
  patience_days: 1460, patience_floor: 0.78, patience_span: 0.55,
  breadth_bonus: 0.035, breadth_cap: 6, unknown_age_days: 300,
  early_rows: 160, live_rows: 24,
};
export const VERSION = 'radar-3 · patient-flow';

export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; listed_at: string | null;
  implied_value_usd: number;
  model: {
    growth_pct: number; growth_factor: number; patience_factor: number;
    breadth_factor: number; rarity_factor: number; age_days: number | null;
    base: number;
  };
  farm_steps: string[];
}
export interface RadarRow {
  rank: number; slug: string; name: string; category: string | null;
  chains: string[]; tvl_usd: number; change_7d: number | null;
  age_days: number | null; implied_value_usd: number;
  growth_pct: number; growth_factor: number; patience_factor: number;
  breadth_factor: number; rarity_factor: number;
  watchlisted: boolean; above_floor: boolean;
}
export interface LiveRow {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; mcap_usd: number | null; change_7d: number | null;
}
export interface RadarData {
  as_of: string; source: string; floor_usd: number; version: string;
  model: Constants; rows: RadarRow[]; live: LiveRow[];
  watchlist_size: number; watchlist_covered: number; above_floor_extra: number;
  board_size: number; early_size: number;
  category_count: number; top_growth: number; median_tvl: number;
}

export class SnapshotError extends Error {
  constructor(message: string) { super(message); this.name = 'SnapshotError'; }
}

const DAY = 86_400_000;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round4 = (v: number): number => Math.round(v * 1e4) / 1e4;
function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.floor((end - start) / DAY));
}

export function hasNoToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
export function rankable(p: Protocol): boolean {
  return hasNoToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name) && !EXCHANGE.test(p.name);
}

/** Category scarcity: a signal computed from the snapshot itself, not a curated list. */
function rarityMap(protocols: Protocol[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of protocols) {
    const key = (p.category ?? 'Uncategorised').toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const out = new Map<string, number>();
  const total = protocols.length || 1;
  for (const [key, count] of counts) {
    out.set(key, round4(1 + 0.35 * (1 - count / total)));
  }
  return out;
}

export interface Score {
  implied: number; growthPct: number; growthFactor: number;
  patienceFactor: number; breadthFactor: number; rarityFactor: number;
  age: number | null;
}
export function score(p: Protocol, asOf: string, c: Constants, rarity: Map<string, number>): Score {
  const growthPct = clamp(number(p.change_7d, 0), c.growth_floor, c.growth_cap);
  const growthFactor = 1 + (growthPct / 100) * c.growth_weight;
  const age = ageDays(asOf, p.listed_at);
  const relevantAge = age ?? c.unknown_age_days;
  const patienceFactor = c.patience_floor +
    (clamp(relevantAge, 0, c.patience_days) / c.patience_days) * c.patience_span;
  const breadthFactor = 1 + Math.min(p.chains.length, c.breadth_cap) * c.breadth_bonus;
  const rarityFactor = rarity.get((p.category ?? 'Uncategorised').toLowerCase()) ?? 1;
  const implied = Math.max(1, Math.round(
    p.tvl_usd * c.base * growthFactor * patienceFactor * breadthFactor * rarityFactor,
  ));
  return { implied, growthPct, growthFactor, patienceFactor, breadthFactor, rarityFactor, age };
}

function bySlug(list: Protocol[]): Map<string, Protocol> {
  return new Map(list.map((p) => [p.slug, p]));
}

/** Six concrete steps. Capital, cadence and hold window derive from the protocol's own record. */
export function farmSteps(p: Protocol, age: number | null): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const capital = clamp(Math.round(40 + 26 * Math.log10(Math.max(1, p.tvl_usd) / 1e6 + 1)), 50, 400);
  const hold = age === null ? 45 : age < 180 ? 75 : age < 730 ? 60 : 45;
  const category = (p.category ?? '').toLowerCase();
  let action: string;
  if (/lend|cdp|collateral/.test(category)) {
    action = `Supply $${capital} of USDC to ${p.name} on ${chain} and borrow a small amount against it.`;
  } else if (/dex|yield|farm|amm/.test(category)) {
    action = `Provide $${capital} of two-sided liquidity to ${p.name} on ${chain}; keep the LP receipt.`;
  } else if (/bridge/.test(category)) {
    action = `Route $${capital} of USDC through ${p.name} to ${chain} and use the bridged balance in its app.`;
  } else if (/stak|restak/.test(category)) {
    action = `Stake $${capital} worth of the chain's native asset through ${p.name} and keep the receipt token.`;
  } else if (/perp|deriv|options/.test(category)) {
    action = `Deposit $${capital} of USDC margin on ${p.name} and open one small hedged position.`;
  } else if (/prediction|lottery|gaming/.test(category)) {
    action = `Fund $${capital} on ${p.name} and take one position in an active market.`;
  } else if (/vault|curator|allocator|yield aggregator/.test(category)) {
    action = `Deposit $${capital} into a ${p.name} vault on ${chain} and keep the share balance.`;
  } else if (/stable/.test(category)) {
    action = `Mint or swap $${capital} into ${p.name}'s stable asset on ${chain} and hold it.`;
  } else if (/rwa|real world/.test(category)) {
    action = `Buy $${capital} of ${p.name}'s on-chain yield asset on ${chain} and hold the tokenised claim.`;
  } else {
    action = `Deposit $${capital} of USDC into ${p.name} on ${chain} and leave the position open.`;
  }
  return [
    `Open one fresh wallet for this farm, fund it with $${capital + 12} and store its recovery phrase offline. Cost: $${capital + 12}, about 5 minutes to set up.`,
    `${action} Cost: $${capital} of working capital plus about $4 in chain fees.`,
    `Repeat one small on-chain action each week: add liquidity, repay a loan, cast a vote or rebalance. Cost: about $2 a week in fees, 10 minutes a week.`,
    `Keep the position untouched for ${hold} days so it appears in more than one eligibility snapshot. Cost: the $${capital} stays deployed, ${hold} days of waiting.`,
    `Check ${p.name}'s own points page once a month and record your wallet, transaction hashes and dates in a farm log. Cost: no fee, 10 minutes a month.`,
    `If a claim page appears, use only the link published by ${p.name} itself; never sign a message that asks for a seed phrase. Cost: nothing, 5 minutes to verify.`,
  ];
}

export function buildBoard(snapshot: Snapshot, c: Constants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, Protocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && rankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug))
    .slice(0, c.early_rows);
  for (const p of early) chosen.set(p.slug, p);

  const rarity = rarityMap(snapshot.protocols);
  const scored = [...chosen.values()].map((p) => ({ p, s: score(p, snapshot.as_of, c, rarity) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || a.p.slug.localeCompare(b.p.slug));
  return scored.map(({ p, s }, i) => ({
    rank: i + 1, slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at,
    implied_value_usd: s.implied,
    model: {
      growth_pct: round4(s.growthPct), growth_factor: round4(s.growthFactor),
      patience_factor: round4(s.patienceFactor), breadth_factor: round4(s.breadthFactor),
      rarity_factor: s.rarityFactor, age_days: s.age, base: c.base,
    },
    farm_steps: farmSteps(p, s.age),
  }));
}

export function liveRows(snapshot: Snapshot, c: Constants = MODEL): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !hasNoToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, c.live_rows)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

export function buildRadar(snapshot: Snapshot, c: Constants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, c);
  const watch = new Set(snapshot.watchlist);
  const rows: RadarRow[] = board.map((r) => ({
    rank: r.rank, slug: r.slug, name: r.name, category: r.category, chains: r.chains,
    tvl_usd: r.tvl_usd, change_7d: r.change_7d, age_days: r.model.age_days,
    implied_value_usd: r.implied_value_usd, growth_pct: r.model.growth_pct,
    growth_factor: r.model.growth_factor, patience_factor: r.model.patience_factor,
    breadth_factor: r.model.breadth_factor, rarity_factor: r.model.rarity_factor,
    watchlisted: watch.has(r.slug), above_floor: r.tvl_usd >= snapshot.floor_usd,
  }));
  const medianTvl = [...snapshot.protocols].map((p) => p.tvl_usd).sort((a, b) => a - b)[Math.floor(snapshot.protocols.length / 2)] ?? 0;
  const watchlistCovered = rows.filter((r) => r.watchlisted).length;
  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    version: VERSION, model: c, rows, live: liveRows(snapshot, c),
    watchlist_size: snapshot.watchlist.length, watchlist_covered: watchlistCovered,
    above_floor_extra: rows.filter((r) => !r.watchlisted && r.above_floor).length,
    board_size: board.length,
    early_size: rows.filter((r) => !r.watchlisted).length,
    category_count: new Set(snapshot.protocols.map((p) => p.category ?? 'Uncategorised')).size,
    top_growth: Math.max(...rows.map((r) => number(r.change_7d, 0))),
    median_tvl: medianTvl,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json lacks as_of');
  if (typeof o.source !== 'string' || typeof o.floor_usd !== 'number') throw new SnapshotError('snapshot.json lacks source or floor_usd');
  if (!Array.isArray(o.protocols) || !Array.isArray(o.watchlist)) throw new SnapshotError('snapshot.json lacks protocols or watchlist');
  const protocols: Protocol[] = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new SnapshotError(`protocol ${i} lacks slug, name or tvl_usd`);
    }
    return {
      slug: p.slug, name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((x): x is string => typeof x === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd,
    protocols, watchlist: o.watchlist.filter((s): s is string => typeof s === 'string') };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) return `missing watchlist slug ${missing[0]}`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${i + 1} wrong`;
    if (!Number.isSafeInteger(board[i]!.implied_value_usd) || board[i]!.implied_value_usd <= 0) return `bad value at ${i + 1}`;
    if (board[i]!.farm_steps.length < 3 || board[i]!.farm_steps.length > 12) return `bad steps at ${i + 1}`;
    for (const step of board[i]!.farm_steps) if (step.length < 20 || step.length > 600) return `bad step length at ${i + 1}`;
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `value rises at ${i + 1}`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row has the same value';
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
