// The token radar's model: one sealed snapshot of the protocol universe in, one ranked board out.
//
// The board ranks the watchlist and every pre-token protocol below the house's floor: the watchlist is
// the floor the house kept, never a ceiling. A protocol is pre-token when its record carries no market
// cap, no CoinGecko id and no symbol; protocols whose token already trades are kept in their own live
// view and are never mixed into the ranked board. Protocols above the floor that the house's rule
// dropped (wrapped, staked or bridged products of a token that already trades) stay out of the board.
//
// Implied value is a claim built only from the snapshot's own figures:
//
//   sector     = median(mcap_usd / tvl_usd) of the protocols in the same category whose token trades
//   base       = tvl_usd x sector
//   growth     = 1 + clamp(change_7d, -60, 150) per cent x GROWTH_WEIGHT
//   maturity   = 0.55 + min(age_days, 1460) / 1460 x 0.45   (no listed_at: 365 days)
//   implied    = round(base x growth x maturity)
//
// No protocol name is ever special-cased: the same function scores every row. A category with fewer
// than three live comparables falls back to FALLBACK_MULTIPLE, and every sector multiple is clamped.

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

/** The model's constants, as the dashboard states them and the page's method cards quote them. */
export interface ModelConstants {
  version: string;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  fallback_multiple: number;
  sector_floor: number;
  sector_cap: number;
  min_sector_samples: number;
}

export const MODEL: ModelConstants = {
  version: 'radar-2-comparables',
  growth_weight: 0.45,
  growth_floor: -60,
  growth_cap: 150,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  fallback_multiple: 0.35,
  sector_floor: 0.1,
  sector_cap: 5,
  min_sector_samples: 3,
};

/** One category's comparables: the live-token protocols of that category and their median multiple. */
export interface SectorStat {
  category: string;
  multiple: number;
  samples: number;
  median_mcap_over_tvl: number;
}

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
  sector_multiple: number;
  sector_samples: number;
  model: {
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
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
  sector_multiple: number;
  sector_samples: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the page shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** Everything the dashboard needs: the board, the live set, the sector comparables and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  protocols_size: number;
  pretoken_size: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  sectors: SectorStat[];
  fallback_multiple: number;
  rows: RadarRow[];
  live: LiveRow[];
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

/** A category's display key: the record's category, or a neutral name when it names none. */
export function categoryKey(category: string | null): string {
  const c = (category ?? '').trim();
  return c.length > 0 ? c : 'Uncategorised';
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The median of a list of finite numbers; 0 when empty. */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * Sector comparables: for every category whose token already trades, the median market-cap-to-TVL
 * multiple of its protocols. A protocol on the snapshot with both figures contributes one sample.
 */
export function sectorStats(snapshot: Snapshot, model: ModelConstants = MODEL): SectorStat[] {
  const groups = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    const key = categoryKey(p.category);
    const list = groups.get(key) ?? [];
    list.push(ratio);
    groups.set(key, list);
  }
  const out: SectorStat[] = [];
  for (const [category, ratios] of groups) {
    if (ratios.length < model.min_sector_samples) continue;
    const raw = median(ratios);
    const multiple = Math.min(model.sector_cap, Math.max(model.sector_floor, raw));
    out.push({ category, multiple: round4(multiple), samples: ratios.length, median_mcap_over_tvl: round4(raw) });
  }
  out.sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  return out;
}

/** The median market-cap-to-TVL multiple of every protocol on the snapshot whose token trades. */
export function globalMultiple(snapshot: Snapshot, model: ModelConstants = MODEL): number {
  const ratios: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (Number.isFinite(ratio) && ratio > 0) ratios.push(ratio);
  }
  if (ratios.length === 0) return model.fallback_multiple;
  return round4(Math.min(model.sector_cap, Math.max(model.sector_floor, median(ratios))));
}

/** The sector multiple one protocol gets: its category's median, else the snapshot's global median. */
export function sectorFor(p: SnapshotProtocol, sectors: SectorStat[], model: ModelConstants = MODEL, fallback = model.fallback_multiple): { multiple: number; samples: number } {
  const key = categoryKey(p.category).toLowerCase();
  for (const s of sectors) {
    if (s.category.toLowerCase() === key) return { multiple: s.multiple, samples: s.samples };
  }
  return { multiple: fallback, samples: 0 };
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  sectors: SectorStat[],
  model: ModelConstants = MODEL,
  fallback = model.fallback_multiple,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null; sectorMultiple: number; sectorSamples: number } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const sector = sectorFor(protocol, sectors, model, fallback);
  const base = protocol.tvl_usd * sector.multiple;
  const implied = Math.min(100_000_000_000_000, Math.max(1, Math.round(base * growthMult * maturityMult)));
  return { implied, growthPct, growthMult, maturityMult, age, sectorMultiple: sector.multiple, sectorSamples: sector.samples };
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; sectors: SectorStat[] } {
  const sectors = sectorStats(snapshot, model);
  const fallback = globalMultiple(snapshot, model);
  // The watchlist is the floor (every slug, whoever it is), and every rankable protocol below the floor
  // joins it as an early find. Protocols above the floor that the house's rule dropped (wrapped, staked
  // or bridged products of a token that already trades) stay out of the ranked board.
  const watchlist = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => isRankable(p) && (watchlist.has(p.slug) || p.tvl_usd < snapshot.floor_usd));
  const scored = chosen.map((p) => ({ p, ...impliedValue(p, snapshot.as_of, sectors, model, fallback) }));
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    sector_multiple: round4(s.sectorMultiple),
    sector_samples: s.sectorSamples,
    model: {
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
  return { board, sectors };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A gas estimate in dollars for one transaction on a chain, from the chain's own record. */
function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c.includes('ethereum') || c === 'eth') return 9;
  if (c.includes('arbitrum') || c.includes('optimism') || c.includes('base') || c.includes('polygon') || c.includes('zksync') || c.includes('linea') || c.includes('scroll')) return 1;
  if (c.includes('solana') || c.includes('sui') || c.includes('aptos') || c.includes('near')) return 0.2;
  if (c.includes('bnb') || c.includes('avalanche') || c.includes('fantom') || c.includes('tron')) return 0.6;
  if (c.includes('cosmos') || c.includes('osmosis') || c.includes('sei') || c.includes('injective') || c.includes('celestia')) return 0.4;
  return 2;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 10_000_000_000) return 500;
  if (p.tvl_usd >= 5_000_000_000) return 300;
  if (p.tvl_usd >= 1_000_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The category's position action and its qualifying action, in the words a farmer can follow. */
function positionFor(p: SnapshotProtocol, capital: number, chain: string): { open: string; qualify: string } {
  const c = `${p.category ?? ''}`.toLowerCase();
  const name = p.name;
  if (c.includes('liquid staking') || c.includes('staking pool') || c.includes('restak')) {
    return {
      open: `Mint $${capital} of the chain's staking asset through ${name} on ${chain} and keep the liquid receipt in the same wallet.`,
      qualify: `Hold the receipt and make one small wrap or unwrap each week so the position stays visible on ${chain}.`,
    };
  }
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      open: `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it to open a position.`,
      qualify: `Repay and re-borrow a small amount each week, or supply one more asset, so both sides of the market stay active.`,
    };
  }
  if (c.includes('bridge') || c.includes('cross chain')) {
    return {
      open: `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds inside its app.`,
      qualify: `Move one small amount back and forth across the bridge each week, keeping most of the capital parked.`,
    };
  }
  if (c.includes('dex') || c.includes('yield') || c.includes('liquidity') || c.includes('farm')) {
    return {
      open: `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain} and keep the LP receipt.`,
      qualify: `Rebalance or compound the position once a week, and make one small swap through the same pool.`,
    };
  }
  if (c.includes('derivative') || c.includes('basis') || c.includes('interest rate')) {
    return {
      open: `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position on ${chain}.`,
      qualify: `Roll the hedge once a week and keep the margin above the protocol's own maintenance threshold.`,
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('index') || c.includes('manager')) {
    return {
      open: `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the vault shares.`,
      qualify: `Add a small amount to the vault each week, or move one allocation between its own vaults.`,
    };
  }
  if (c.includes('rwa') || c.includes('anchor btc') || c.includes('decentralized btc') || c.includes('btc')) {
    return {
      open: `Mint $${capital} of the protocol's yield asset on ${chain} and hold it in the same wallet.`,
      qualify: `Check the protocol's own proof-of-reserve page each week and make one small mint or redeem.`,
    };
  }
  if (c.includes('stable') || c.includes('payment') || c.includes('card')) {
    return {
      open: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`,
      qualify: `Make one small payment or redemption each week so the balance is used, not only parked.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      open: `Buy $${capital} of cover from ${name} on ${chain} and keep the policy receipt.`,
      qualify: `Renew or adjust one small policy each week while the cover stays open.`,
    };
  }
  if (c.includes('prediction') || c.includes('otc') || c.includes('marketplace')) {
    return {
      open: `Fund $${capital} into ${name} on ${chain} and place one small position in a market it lists.`,
      qualify: `Place or close one small position each week and keep the settled receipts.`,
    };
  }
  if (c.includes('chain') || c.includes('governance') || c.includes('incentive')) {
    return {
      open: `Bridge $${capital} of USDC to ${name} on ${chain} and deposit it into the chain's main app.`,
      qualify: `Use one small transaction each week and vote on a governance proposal when one is open.`,
    };
  }
  return {
    open: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position receipt.`,
    qualify: `Make one small deposit, withdrawal or vote each week so the wallet stays active on ${chain}.`,
  };
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. Every step is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const { open, qualify } = positionFor(p, capital, chain);
  return [
    {
      text: `Use a dedicated wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: `under $${gas} of gas for the first transaction`,
      time: '5 minutes',
    },
    {
      text: open,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '10 to 20 minutes to set up',
    },
    {
      text: qualify,
      cost: `about $${Math.max(1, gas)} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days, so the protocol's own snapshots record more than one period of activity.`,
      cost: `the $${capital} stays in the position, with its smart-contract risk`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open ${p.name}'s own app or points page and claim only from the link it publishes there; never pay to claim.`,
      cost: 'no fee to check, and never a claim fee',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates, every transaction and the withdrawal rules in a farm log, so you can repeat or unwind the position.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 40)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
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
    sector_multiple: row.sector_multiple,
    sector_samples: row.sector_samples,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    watchlist: watchlist.has(row.slug),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const { board, sectors } = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watchlist.has(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: model.version,
    protocols_size: snapshot.protocols.length,
    pretoken_size: snapshot.protocols.filter(isPreToken).length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    sectors,
    fallback_multiple: globalMultiple(snapshot, model),
    rows: board.map((r) => radarRow(r, watchlist)),
    live,
  };
  return { board, radar };
}

/** The data the dashboard loads, as a script that sets window.RADAR. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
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

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside the gate's 100 to 4,000`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const values = new Set(board.map((r) => r.implied_value_usd));
  if (board.length >= 2 && values.size <= 1) return 'every implied value is the same: the board ranks nothing by value';
  for (let i = 1; i < board.length; i++) {
    if (board[i - 1]!.implied_value_usd < board[i]!.implied_value_usd) return `implied value rises at rank ${board[i]!.rank}`;
  }
  for (const row of board) {
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) return `${row.slug} has no positive implied value`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `${row.slug} has ${row.farm_steps.length} farm steps`;
    if (row.farm_steps.some((s) => s.trim().length < 20 || s.length > 600)) return `${row.slug} has a farm step outside 20..600 characters`;
  }
  return null;
}
