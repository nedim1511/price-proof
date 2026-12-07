import { MarketDataClient, RawPoolItem } from './coingeckoClient.js';
import {
  CandleRecord,
  EvidenceFlag,
  LegDirection,
  NaiveComparison,
  PoolCandidateRecord,
  PoolDiscoverySummary,
  TokenProgramLabel,
  TransactionEventType,
  TrapType,
  ValuationEvidence,
  ValuationStatus,
} from './types.js';

export const MAX_POOL_PAGES = 5;
export const POOLS_PER_PAGE = 20;
export const MAX_OHLCV_PROBES = 5;
export const OHLCV_CANDLE_LIMIT = 65; // Full 60 completed minutes + containing minute + buffer
export const FRESHNESS_MAX_SECONDS = 3600;
export const MAX_CANDLE_AGE_SECONDS = 86_400; // Beyond 24h -> UNRESOLVED (never price off multi-day stale trades)
export const MAX_ADJACENT_LOOKAHEAD_AGE_SECONDS = 600; // Only compute look-ahead deltaPct if prior candle <= 10m old
export const MIN_PRE_TX_VOLUME_USD = 25;
export const MAX_MULTI_POOL_SPREAD_PCT = 10;

const MAJOR_QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112', // WSOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

export interface EngineInput {
  mint: string;
  blockTime: number;
  blockTimeUtc: string;
  netAmountUi: string;
  tokenProgram: TokenProgramLabel;
  nativeSolDeltaLamports: string | null;
  eventType?: TransactionEventType;
  direction?: LegDirection;
  counterpartySummary?: string | null;
}

export interface EngineOutput {
  symbol: string | null;
  name: string | null;
  poolDiscovery: PoolDiscoverySummary;
  naiveComparison: NaiveComparison;
  evidence: ValuationEvidence;
}

interface ProbedPoolOutcome {
  candidate: PoolCandidateRecord;
  validPriorCandles: CandleRecord[];
  excludedLookAheadCandles: CandleRecord[];
  recent60mVolumeUsd: number;
  allPriorCandlesVolumeUsd: number;
  latestValidCandle: CandleRecord | null;
  candleAgeSeconds: number | null;
}

function parsePoolCreatedAtMs(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function buildCandleRecord(
  tuple: [number, number, number, number, number, number],
  blockTime: number,
  poolCreatedAtMs: number | null
): CandleRecord | null {
  const [candleStartEpoch, openUsd, highUsd, lowUsd, closeUsd, volumeUsd] = tuple;
  if (
    !Number.isFinite(candleStartEpoch) ||
    !Number.isFinite(openUsd) ||
    !Number.isFinite(highUsd) ||
    !Number.isFinite(lowUsd) ||
    !Number.isFinite(closeUsd) ||
    !Number.isFinite(volumeUsd) ||
    openUsd <= 0 ||
    highUsd <= 0 ||
    lowUsd <= 0 ||
    closeUsd <= 0 ||
    volumeUsd < 0
  ) {
    return null;
  }

  // OHLC structural sanity check
  if (highUsd < lowUsd || highUsd < openUsd || highUsd < closeUsd || lowUsd > openUsd || lowUsd > closeUsd) {
    return null;
  }

  const candleCloseEpoch = candleStartEpoch + 60;
  // Reject any candle whose entire 60s window closed before the pool existed
  if (poolCreatedAtMs !== null && candleCloseEpoch * 1000 <= poolCreatedAtMs) {
    return null;
  }

  return {
    candleStartEpoch,
    candleStartUtc: new Date(candleStartEpoch * 1000).toISOString(),
    candleCloseEpoch,
    candleCloseUtc: new Date(candleCloseEpoch * 1000).toISOString(),
    openUsd,
    highUsd,
    lowUsd,
    closeUsd,
    volumeUsd,
    isLookAhead: candleCloseEpoch > blockTime,
  };
}

function resolveCurrentTokenSpot(raw: RawPoolItem, targetRole: 'base' | 'quote'): number | null {
  if (targetRole === 'base') {
    return raw.baseTokenPriceUsd ?? raw.tokenPriceUsd ?? null;
  }
  return raw.quoteTokenPriceUsd ?? raw.tokenPriceUsd ?? null;
}

export function selectPoolsToProbe(
  eligible: PoolCandidateRecord[],
  maxProbes = MAX_OHLCV_PROBES
): PoolCandidateRecord[] {
  if (eligible.length <= maxProbes) return [...eligible];

  const selected: PoolCandidateRecord[] = [];
  const seen = new Set<string>();

  for (const pool of eligible.slice(0, 3)) {
    selected.push(pool);
    seen.add(pool.address);
  }

  for (const pool of eligible) {
    if (selected.length >= maxProbes) break;
    if (seen.has(pool.address)) continue;
    const counterparty =
      pool.targetRole === 'base' ? pool.quoteTokenAddress : pool.baseTokenAddress;
    if (MAJOR_QUOTE_MINTS.has(counterparty)) {
      selected.push(pool);
      seen.add(pool.address);
    }
  }

  for (const pool of eligible) {
    if (selected.length >= maxProbes) break;
    if (seen.has(pool.address)) continue;
    selected.push(pool);
    seen.add(pool.address);
  }

  return selected;
}

function computeMultiPoolSpread(
  outcomes: ProbedPoolOutcome[],
  selectedOutcome: ProbedPoolOutcome
): { spreadPct: number | null; comparablePoolsCount: number } {
  const selectedClose = selectedOutcome.latestValidCandle?.closeUsd;
  const selectedAge = selectedOutcome.candleAgeSeconds;
  if (!selectedClose || selectedClose <= 0 || selectedAge === null) {
    return { spreadPct: null, comparablePoolsCount: 0 };
  }

  const isSelectedFresh = selectedAge <= FRESHNESS_MAX_SECONDS;
  const comparable = outcomes.filter((o) => {
    if (!o.latestValidCandle || o.candleAgeSeconds === null) return false;
    if (o.latestValidCandle.closeUsd <= 0) return false;
    if (o.candleAgeSeconds > MAX_CANDLE_AGE_SECONDS) return false;
    if (isSelectedFresh) {
      return o.candleAgeSeconds <= FRESHNESS_MAX_SECONDS && o.recent60mVolumeUsd >= 5;
    }
    return o.candleAgeSeconds <= Math.max(selectedAge * 2, 7200) && o.allPriorCandlesVolumeUsd >= 5;
  });

  if (comparable.length < 2) {
    return { spreadPct: null, comparablePoolsCount: comparable.length };
  }
  const closes = comparable.map((o) => o.latestValidCandle!.closeUsd);
  const minClose = Math.min(...closes);
  const maxClose = Math.max(...closes);
  const rawPct = ((maxClose - minClose) / selectedClose) * 100;
  // Round to 6 decimal places so exact boundary ratios like 1.10 / 1.00 evaluate to 10.0, not 10.000000000000009
  const spreadPct = Math.round(rawPct * 1e6) / 1e6;
  return { spreadPct, comparablePoolsCount: comparable.length };
}

export async function runHistoricalValuation(
  client: MarketDataClient,
  input: EngineInput,
  signal?: AbortSignal
): Promise<EngineOutput> {
  const {
    mint,
    blockTime,
    blockTimeUtc,
    netAmountUi,
    tokenProgram,
    nativeSolDeltaLamports,
    eventType,
    direction,
    counterpartySummary,
  } = input;
  const blockTimeMs = blockTime * 1000;
  const netAmountNumeric = Number(netAmountUi);

  // 1. Fetch token metadata & paginated candidate pools (up to 5 pages)
  const tokenMetaPromise = client.getTokenMetadata(mint, signal).catch(() => null);

  const discoveredRaw: RawPoolItem[] = [];
  const seenAddresses = new Set<string>();
  let pagesChecked = 0;
  let lastPageLength = 0;

  for (let page = 1; page <= MAX_POOL_PAGES; page++) {
    const pageRows = await client.getTokenPoolsPage(mint, page, signal);
    pagesChecked = page;
    lastPageLength = pageRows.length;
    for (const row of pageRows) {
      if (seenAddresses.has(row.address)) continue;
      seenAddresses.add(row.address);
      discoveredRaw.push(row);
    }
    if (pageRows.length < POOLS_PER_PAGE) {
      break;
    }
  }

  const discoveryTruncated = pagesChecked === MAX_POOL_PAGES && lastPageLength >= POOLS_PER_PAGE;
  const tokenMeta = await tokenMetaPromise;

  // 2. Partition into rejected post-tx pools, unknown-creation pools, and eligible pre-tx pools
  const rejectedPostTxPools: PoolCandidateRecord[] = [];
  const eligiblePreTxPools: PoolCandidateRecord[] = [];
  const allCandidates: PoolCandidateRecord[] = [];
  let rejectedPostTxCount = 0;
  let rejectedUnknownCreationCount = 0;

  discoveredRaw.forEach((raw, idx) => {
    const targetRole: 'base' | 'quote' | null =
      raw.baseTokenAddress === mint
        ? 'base'
        : raw.quoteTokenAddress === mint
          ? 'quote'
          : null;
    if (!targetRole) return;

    const poolCreatedAtMs = parsePoolCreatedAtMs(raw.poolCreatedAt);
    const poolCreatedAtEpoch = poolCreatedAtMs !== null ? Math.floor(poolCreatedAtMs / 1000) : null;
    const poolCreatedAtUtc =
      poolCreatedAtMs !== null ? new Date(poolCreatedAtMs).toISOString() : null;

    const candidate: PoolCandidateRecord = {
      address: raw.address,
      name: raw.name,
      dex: raw.dex,
      poolCreatedAtUtc,
      poolCreatedAtEpoch,
      poolCreatedAtMs,
      currentRank: idx + 1,
      baseTokenAddress: raw.baseTokenAddress,
      quoteTokenAddress: raw.quoteTokenAddress,
      targetRole,
      currentReserveUsd: raw.reserveInUsd,
      currentVolume24hUsd: raw.volume24hUsd,
      currentTokenPriceUsd: resolveCurrentTokenSpot(raw, targetRole),
    };
    allCandidates.push(candidate);

    if (poolCreatedAtMs === null) {
      candidate.rejectionKind = 'UNKNOWN_CREATION';
      candidate.rejectionReason = 'Missing pool_created_at timestamp; cannot confirm pre-tx existence.';
      rejectedPostTxPools.push(candidate);
      rejectedUnknownCreationCount++;
    } else if (poolCreatedAtMs > blockTimeMs) {
      candidate.rejectionKind = 'POST_TX';
      candidate.rejectionReason = `Created at ${poolCreatedAtUtc}, which is after transaction blockTime ${blockTimeUtc}.`;
      rejectedPostTxPools.push(candidate);
      rejectedPostTxCount++;
    } else {
      eligiblePreTxPools.push(candidate);
    }
  });

  // 3. Probe top eligible pre-tx pools (bounded to MAX_OHLCV_PROBES = 5) with Promise.allSettled
  const poolsToProbe = selectPoolsToProbe(eligiblePreTxPools, MAX_OHLCV_PROBES);
  const unprobedEligiblePoolsCount = Math.max(0, eligiblePreTxPools.length - poolsToProbe.length);
  const probedOutcomes: ProbedPoolOutcome[] = [];
  const allExcludedLookAhead: Array<
    CandleRecord & { poolAddress: string; poolName: string; dex: string }
  > = [];
  let partialProbeFailures = 0;
  let denominationUnconfirmedCount = 0;

  const settledProbes = await Promise.allSettled(
    poolsToProbe.map(async (candidate) => {
      const ohlcv = await client.getPoolMinuteOhlcv(
        candidate.address,
        mint,
        blockTime,
        OHLCV_CANDLE_LIMIT,
        signal
      );
      return { candidate, ohlcv };
    })
  );

  for (let i = 0; i < settledProbes.length; i++) {
    const settled = settledProbes[i];
    const candidate = poolsToProbe[i];
    candidate.probedOhlcv = true;

    if (settled.status === 'rejected') {
      partialProbeFailures++;
      candidate.probeError = true;
      candidate.validPriorCandlesCount = 0;
      candidate.excludedLookAheadCandlesCount = 0;
      candidate.preTxWindowVolumeUsd = 0;
      candidate.latestValidCloseUsd = null;
      candidate.latestValidCandleCloseUtc = null;
      candidate.candleAgeSeconds = null;
      continue;
    }

    const { ohlcv } = settled.value;

    // FAIL-CLOSED: require explicit confirmation that meta.base.address === mint whenever candles are returned
    if (ohlcv.candles.length > 0 && ohlcv.baseAddress !== mint) {
      denominationUnconfirmedCount++;
      candidate.denominationUnconfirmed = true;
      candidate.validPriorCandlesCount = 0;
      candidate.excludedLookAheadCandlesCount = 0;
      candidate.preTxWindowVolumeUsd = 0;
      candidate.latestValidCloseUsd = null;
      candidate.latestValidCandleCloseUtc = null;
      candidate.candleAgeSeconds = null;
      continue;
    }

    // Deduplicate candles by candleStartEpoch, validate OHLC sanity & pool creation boundary
    const dedupedByStart = new Map<number, CandleRecord>();
    for (const tuple of ohlcv.candles) {
      const parsed = buildCandleRecord(tuple, blockTime, candidate.poolCreatedAtMs);
      if (parsed && !dedupedByStart.has(parsed.candleStartEpoch)) {
        dedupedByStart.set(parsed.candleStartEpoch, parsed);
      }
    }

    const parsedCandles = [...dedupedByStart.values()].sort(
      (a, b) => b.candleStartEpoch - a.candleStartEpoch
    );

    // STRICT INVARIANT: only candles whose 60s window closed at or before blockTime
    const validPriorCandles = parsedCandles.filter((c) => !c.isLookAhead);
    const excludedLookAhead = parsedCandles.filter((c) => c.isLookAhead);

    for (const lac of excludedLookAhead) {
      allExcludedLookAhead.push({
        ...lac,
        poolAddress: candidate.address,
        poolName: candidate.name,
        dex: candidate.dex,
      });
    }

    const recent60mVolumeUsd = validPriorCandles
      .filter((c) => blockTime - c.candleCloseEpoch <= FRESHNESS_MAX_SECONDS)
      .reduce((sum, c) => sum + c.volumeUsd, 0);

    const allPriorCandlesVolumeUsd = validPriorCandles.reduce(
      (sum, c) => sum + c.volumeUsd,
      0
    );

    const latestValidCandle = validPriorCandles[0] ?? null;
    const candleAgeSeconds = latestValidCandle
      ? blockTime - latestValidCandle.candleCloseEpoch
      : null;

    const isCandidateFresh =
      candleAgeSeconds !== null && candleAgeSeconds <= FRESHNESS_MAX_SECONDS;

    candidate.validPriorCandlesCount = validPriorCandles.length;
    candidate.excludedLookAheadCandlesCount = excludedLookAhead.length;
    candidate.preTxWindowVolumeUsd = isCandidateFresh
      ? recent60mVolumeUsd
      : allPriorCandlesVolumeUsd;
    candidate.latestValidCloseUsd = latestValidCandle?.closeUsd ?? null;
    candidate.latestValidCandleCloseUtc = latestValidCandle?.candleCloseUtc ?? null;
    candidate.candleAgeSeconds = candleAgeSeconds;

    probedOutcomes.push({
      candidate,
      validPriorCandles,
      excludedLookAheadCandles: excludedLookAhead,
      recent60mVolumeUsd,
      allPriorCandlesVolumeUsd,
      latestValidCandle,
      candleAgeSeconds,
    });
  }

  // 4. Rank eligible probed pools by pre-transfer volume & freshness (rejecting candles > 24h old)
  const outcomesWithAnyCandle = probedOutcomes.filter((o) => o.latestValidCandle !== null);
  const outcomesWithin24h = outcomesWithAnyCandle.filter(
    (o) => o.candleAgeSeconds !== null && o.candleAgeSeconds <= MAX_CANDLE_AGE_SECONDS
  );
  const freshOutcomes = outcomesWithin24h.filter(
    (o) => o.candleAgeSeconds !== null && o.candleAgeSeconds <= FRESHNESS_MAX_SECONDS
  );

  const rankedOutcomes = (freshOutcomes.length > 0 ? [...freshOutcomes] : [...outcomesWithin24h]).sort(
    (a, b) => {
      if (freshOutcomes.length > 0) {
        // Prefer pools clearing the $25 liquidity threshold first, then freshest / highest 60m volume
        const aMeetsVol = a.recent60mVolumeUsd >= MIN_PRE_TX_VOLUME_USD;
        const bMeetsVol = b.recent60mVolumeUsd >= MIN_PRE_TX_VOLUME_USD;
        if (aMeetsVol !== bMeetsVol) return aMeetsVol ? -1 : 1;
        if (b.recent60mVolumeUsd !== a.recent60mVolumeUsd) {
          return b.recent60mVolumeUsd - a.recent60mVolumeUsd;
        }
        return (a.candleAgeSeconds ?? Number.MAX_SAFE_INTEGER) - (b.candleAgeSeconds ?? Number.MAX_SAFE_INTEGER);
      }
      const ageDiff =
        (a.candleAgeSeconds ?? Number.MAX_SAFE_INTEGER) -
        (b.candleAgeSeconds ?? Number.MAX_SAFE_INTEGER);
      if (ageDiff !== 0) return ageDiff;
      return b.allPriorCandlesVolumeUsd - a.allPriorCandlesVolumeUsd;
    }
  );

  const selectedOutcome = rankedOutcomes[0] ?? null;

  // 5. Build flags & honest status verdict
  const flags: EvidenceFlag[] = [];

  const hasResolvedCandle = Boolean(selectedOutcome && selectedOutcome.latestValidCandle);
  const outcomeVerb = hasResolvedCandle
    ? 'valued against strictly pre-transaction 1m DEX candles'
    : 'selected for valuation (no qualifying pre-transaction candle available)';

  if (eventType === 'SWAP') {
    const legDesc = direction === 'OUT' ? 'outgoing token leg' : 'incoming token leg';
    const counterDesc = counterpartySummary ? ` (${counterpartySummary})` : '';
    flags.push({
      code: 'SWAP_LEG_VALUATION',
      severity: 'info',
      message: `DEX swap ${legDesc}${counterDesc} ${outcomeVerb}.`,
    });
  } else if (eventType === 'EXCHANGE') {
    const legDesc = direction === 'OUT' ? 'outgoing token leg' : 'incoming token leg';
    const counterDesc = counterpartySummary ? ` (${counterpartySummary})` : '';
    flags.push({
      code: 'EXCHANGE_LEG_VALUATION',
      severity: 'info',
      message: `Multi-asset ${legDesc}${counterDesc} ${outcomeVerb}.`,
    });
  } else if (eventType === 'NATIVE_SOL_TRANSFER') {
    flags.push({
      code: 'NATIVE_SOL_VALUATION',
      severity: 'info',
      message: hasResolvedCandle
        ? 'Native SOL transfer valued via Wrapped SOL (SOL) DEX pools on CoinGecko.'
        : 'Native SOL transfer selected; queried via Wrapped SOL (SOL) DEX pools on CoinGecko.',
    });
  } else if (eventType === 'TRANSFER_OUT') {
    flags.push({
      code: 'OUTGOING_LEG_VALUATION',
      severity: 'info',
      message: `Outgoing token transfer or burn quantity ${outcomeVerb}.`,
    });
  }

  if (tokenProgram === 'Token-2022') {
    flags.push({
      code: 'TOKEN_2022_PROGRAM',
      severity: 'info',
      message: 'Token uses Token-2022 program; net settled delta reflects raw balance after any withheld transfer fees.',
    });
  }

  if (
    eventType !== 'SWAP' &&
    eventType !== 'EXCHANGE' &&
    eventType !== 'WRAP' &&
    eventType !== 'NATIVE_SOL_TRANSFER' &&
    nativeSolDeltaLamports !== null &&
    BigInt(nativeSolDeltaLamports) < -5_000_000n
  ) {
    flags.push({
      code: 'NATIVE_SOL_OUTFLOW_PRESENT',
      severity: 'info',
      message: 'Wallet also had a native SOL outflow (> 0.005 SOL) in this transaction.',
    });
  }

  if (rejectedPostTxCount > 0) {
    flags.push({
      code: 'POST_TX_POOLS_REJECTED',
      severity: 'warning',
      message: `Rejected ${rejectedPostTxCount} pool(s) created after transaction timestamp.`,
    });
  }

  if (rejectedUnknownCreationCount > 0) {
    flags.push({
      code: 'UNKNOWN_CREATION_POOLS_REJECTED',
      severity: 'warning',
      message: `Excluded ${rejectedUnknownCreationCount} pool(s) missing pool_created_at metadata.`,
    });
  }

  if (allExcludedLookAhead.length > 0) {
    flags.push({
      code: 'LOOK_AHEAD_CANDLE_EXCLUDED',
      severity: 'warning',
      message: `Excluded ${allExcludedLookAhead.length} containing 1m candle(s) where candleStart + 60 > blockTime (may include trades at or after blockTime).`,
    });
  }

  if (discoveryTruncated) {
    flags.push({
      code: 'POOL_DISCOVERY_TRUNCATED',
      severity: 'info',
      message: `Pool discovery reached the ${MAX_POOL_PAGES}-page cap (${allCandidates.length} pools checked); older pools ranked beyond page ${MAX_POOL_PAGES} were not inspected.`,
    });
  }

  if (unprobedEligiblePoolsCount > 0) {
    flags.push({
      code: 'UNPROBED_ELIGIBLE_POOLS',
      severity: 'info',
      message: `Sampled OHLCV for ${poolsToProbe.length} of ${eligiblePreTxPools.length} eligible pre-tx pools (${unprobedEligiblePoolsCount} lower-ranked eligible pools not probed).`,
    });
  }

  if (partialProbeFailures > 0) {
    flags.push({
      code: 'OHLCV_PROBE_PARTIAL_FAILURE',
      severity: 'warning',
      message: `${partialProbeFailures} of ${poolsToProbe.length} pool OHLCV probe(s) failed upstream and were skipped.`,
    });
  }

  if (denominationUnconfirmedCount > 0) {
    flags.push({
      code: 'CANDLE_DENOMINATION_UNCONFIRMED',
      severity: 'warning',
      message: `Ignored OHLCV candles from ${denominationUnconfirmedCount} pool(s) because CoinGecko meta.base.address did not confirm target mint denomination.`,
    });
  }

  let evidence: ValuationEvidence;

  if (!selectedOutcome || !selectedOutcome.latestValidCandle) {
    const noEligiblePool = eligiblePreTxPools.length === 0;
    const onlyOver24h = !noEligiblePool && outcomesWithAnyCandle.length > 0 && outcomesWithin24h.length === 0;

    if (onlyOver24h) {
      const oldestFresh = outcomesWithAnyCandle.sort(
        (a, b) => (a.candleAgeSeconds ?? Number.MAX_SAFE_INTEGER) - (b.candleAgeSeconds ?? Number.MAX_SAFE_INTEGER)
      )[0];
      const hoursOld = Math.round((oldestFresh.candleAgeSeconds ?? 0) / 3600);
      flags.push({
        code: 'CANDLE_EXCEEDED_24H_CAP',
        severity: 'critical',
        message: `Most recent completed pre-tx candle in sampled pools was ${hoursOld}h old (> 24h cap); abstaining rather than pricing off stale trades.`,
      });
    } else {
      flags.push({
        code: noEligiblePool ? 'NO_ELIGIBLE_PRE_TX_POOL' : 'NO_PRIOR_COMPLETED_CANDLE',
        severity: 'critical',
        message: noEligiblePool
          ? `None of the ${allCandidates.length} checked pool(s) across ${pagesChecked} page(s) were confirmed to exist on or before ${blockTimeUtc}.`
          : `Sampled ${poolsToProbe.length} eligible pre-tx pool(s), but none returned a usable completed 1-minute candle closing on or before ${blockTimeUtc}.`,
      });
    }

    evidence = {
      status: 'UNRESOLVED',
      statusReason: noEligiblePool
        ? 'No eligible pre-transaction DEX pool was confirmed at blockTime among checked pools. Price and USD value are left blank.'
        : onlyOver24h
          ? 'No completed pre-transfer 1-minute candle existed within 24 hours prior to blockTime in sampled pools. Price and USD value are left blank.'
          : 'No usable completed pre-transfer 1-minute candle was returned from sampled pre-tx pools. Price and USD value are left blank.',
      selectedPool: null,
      selectedPoolName: null,
      dex: null,
      poolCreatedAtUtc: null,
      candleStartUtc: null,
      candleCloseUtc: null,
      candleAgeSeconds: null,
      openPriceUsd: null,
      highPriceUsd: null,
      lowPriceUsd: null,
      closePriceUsd: null,
      candleVolumeUsd: null,
      preTxWindowVolumeUsd: null,
      preTxWindowBasis: null,
      totalValueUsd: null,
      comparablePoolsCount: 0,
      multiPoolSpreadPct: null,
      recentPriorCandles: [],
      flags,
    };
  } else {
    const candle = selectedOutcome.latestValidCandle;
    const ageSeconds = selectedOutcome.candleAgeSeconds!;
    const isFreshWindow = ageSeconds <= FRESHNESS_MAX_SECONDS;
    const preTxWindowBasis: '60m' | 'prior_candles' = isFreshWindow ? '60m' : 'prior_candles';
    const windowVolumeUsd = isFreshWindow
      ? selectedOutcome.recent60mVolumeUsd
      : selectedOutcome.allPriorCandlesVolumeUsd;
    const { spreadPct: multiPoolSpreadPct, comparablePoolsCount } = computeMultiPoolSpread(
      outcomesWithin24h,
      selectedOutcome
    );

    if (selectedOutcome.candidate.targetRole === 'quote') {
      flags.push({
        code: 'TARGET_IS_QUOTE_TOKEN',
        severity: 'info',
        message: `Target mint is the quote asset in ${selectedOutcome.candidate.name}; CoinGecko OHLCV was queried with explicit token=${mint} and confirmed via meta.base.address.`,
      });
    }

    let isThin = false;
    const thinReasons: string[] = [];

    if (ageSeconds > FRESHNESS_MAX_SECONDS) {
      isThin = true;
      thinReasons.push(`latest completed candle closed ${Math.round(ageSeconds / 60)} min before tx (> 60 min)`);
      flags.push({
        code: 'STALE_CANDLE_OVER_60M',
        severity: 'warning',
        message: `Stale observation: latest completed 1m candle closed ${ageSeconds}s (${Math.round(ageSeconds / 60)} min) before blockTime.`,
      });
    }

    if (windowVolumeUsd < MIN_PRE_TX_VOLUME_USD) {
      isThin = true;
      thinReasons.push(`observed pre-tx window volume was $${windowVolumeUsd.toFixed(2)} (< $${MIN_PRE_TX_VOLUME_USD})`);
      flags.push({
        code: 'LOW_PRE_TX_VOLUME_UNDER_25_USD',
        severity: 'warning',
        message: `Thin pre-transfer volume: $${windowVolumeUsd.toFixed(2)} USD observed across prior candles (< $${MIN_PRE_TX_VOLUME_USD} threshold).`,
      });
    }

    if (multiPoolSpreadPct !== null && multiPoolSpreadPct > MAX_MULTI_POOL_SPREAD_PCT) {
      isThin = true;
      thinReasons.push(`${multiPoolSpreadPct.toFixed(1)}% spread across ${comparablePoolsCount} eligible pools (> ${MAX_MULTI_POOL_SPREAD_PCT}%)`);
      flags.push({
        code: 'MULTI_POOL_SPREAD_OVER_10_PCT',
        severity: 'warning',
        message: `Material cross-pool divergence: ${multiPoolSpreadPct.toFixed(2)}% price spread across ${comparablePoolsCount} eligible pre-tx pools.`,
      });
    }

    const status: ValuationStatus = isThin ? 'THIN_MARKET' : 'OBSERVED';
    const spreadSummary =
      comparablePoolsCount >= 2 && multiPoolSpreadPct !== null
        ? `across ${comparablePoolsCount} comparable pools (${multiPoolSpreadPct.toFixed(2)}% spread)`
        : 'from a single qualifying pre-tx pool (multi-pool spread unavailable)';

    const statusReason = isThin
      ? `Pre-transfer completed 1m candle observed, flagged as THIN_MARKET: ${thinReasons.join('; ')}.`
      : `Strictly prior completed 1m candle observed within 60 minutes with $${windowVolumeUsd.toFixed(2)} USD 60m pre-transfer volume ${spreadSummary}.`;

    const totalValueUsd = Number.isFinite(netAmountNumeric)
      ? netAmountNumeric * candle.closeUsd
      : null;

    evidence = {
      status,
      statusReason,
      selectedPool: selectedOutcome.candidate.address,
      selectedPoolName: selectedOutcome.candidate.name,
      dex: selectedOutcome.candidate.dex,
      poolCreatedAtUtc: selectedOutcome.candidate.poolCreatedAtUtc,
      candleStartUtc: candle.candleStartUtc,
      candleCloseUtc: candle.candleCloseUtc,
      candleAgeSeconds: ageSeconds,
      openPriceUsd: candle.openUsd,
      highPriceUsd: candle.highUsd,
      lowPriceUsd: candle.lowUsd,
      closePriceUsd: candle.closeUsd,
      candleVolumeUsd: candle.volumeUsd,
      preTxWindowVolumeUsd: windowVolumeUsd,
      preTxWindowBasis,
      totalValueUsd,
      comparablePoolsCount,
      multiPoolSpreadPct,
      recentPriorCandles: selectedOutcome.validPriorCandles.slice(0, 10),
      flags,
    };
  }

  // 6. Build Naïve vs. Defensible comparison (never mixing pools across look-ahead deltaPct!)
  const naiveTopPool = allCandidates[0] ?? null;
  let naivePoolPreTxCandlesCount: number | null = null;
  const topPoolRejectedPostTx = Boolean(naiveTopPool && naiveTopPool.rejectionKind === 'POST_TX');
  const topPoolRejectedUnknown = Boolean(
    naiveTopPool && naiveTopPool.rejectionKind === 'UNKNOWN_CREATION'
  );

  if (naiveTopPool) {
    if (topPoolRejectedPostTx || topPoolRejectedUnknown) {
      // Secondary diagnostic probe: verify whether today's #1 pool returned any completed pre-tx candles
      const naiveOhlcv = await client
        .getPoolMinuteOhlcv(naiveTopPool.address, mint, blockTime, 5, signal)
        .catch(() => null);
      if (naiveOhlcv && (naiveOhlcv.candles.length === 0 || naiveOhlcv.baseAddress === mint)) {
        const completedNaiveCandles = naiveOhlcv.candles
          .map((c) => buildCandleRecord(c, blockTime, null))
          .filter((c): c is CandleRecord => c !== null && !c.isLookAhead);
        naivePoolPreTxCandlesCount = completedNaiveCandles.length;
      }
    } else {
      const probedNaive = probedOutcomes.find(
        (o) => o.candidate.address === naiveTopPool.address
      );
      if (probedNaive) {
        naivePoolPreTxCandlesCount = probedNaive.validPriorCandles.length;
      }
    }
  }

  // Strictly scope look-ahead comparison to the SELECTED pool ONLY so deltaPct never mixes two venues
  const selectedLookAhead = selectedOutcome?.excludedLookAheadCandles[0]
    ? {
        ...selectedOutcome.excludedLookAheadCandles[0],
        poolAddress: selectedOutcome.candidate.address,
        poolName: selectedOutcome.candidate.name,
        dex: selectedOutcome.candidate.dex,
      }
    : null;

  let trapType: TrapType = 'NONE';
  if (topPoolRejectedPostTx && selectedLookAhead) {
    trapType = 'POST_TX_POOL_AND_LOOK_AHEAD';
  } else if (topPoolRejectedPostTx) {
    trapType = 'POST_TX_POOL';
  } else if (topPoolRejectedUnknown) {
    trapType = 'UNKNOWN_POOL_CREATION';
  } else if (selectedLookAhead) {
    trapType = 'LOOK_AHEAD_CANDLE';
  }

  let naiveHistoricalPriceUsd: number | null = null;
  let naiveHistoricalValueUsd: number | null = null;
  let naiveCandleStartUtc: string | null = null;
  let naiveCandleCloseUtc: string | null = null;
  let deltaUsdPerToken: number | null = null;
  let deltaTotalValueUsd: number | null = null;
  let deltaPct: number | null = null;
  let deltaSuppressedReason: string | null = null;

  if (selectedLookAhead) {
    naiveHistoricalPriceUsd = selectedLookAhead.closeUsd;
    naiveCandleStartUtc = selectedLookAhead.candleStartUtc;
    naiveCandleCloseUtc = selectedLookAhead.candleCloseUtc;
    if (Number.isFinite(netAmountNumeric)) {
      naiveHistoricalValueUsd = netAmountNumeric * naiveHistoricalPriceUsd;
    }
    if (evidence.closePriceUsd !== null && evidence.closePriceUsd > 0) {
      if (
        evidence.candleAgeSeconds !== null &&
        evidence.candleAgeSeconds <= MAX_ADJACENT_LOOKAHEAD_AGE_SECONDS
      ) {
        deltaUsdPerToken = naiveHistoricalPriceUsd - evidence.closePriceUsd;
        deltaPct = (deltaUsdPerToken / evidence.closePriceUsd) * 100;
        if (naiveHistoricalValueUsd !== null && evidence.totalValueUsd !== null) {
          deltaTotalValueUsd = naiveHistoricalValueUsd - evidence.totalValueUsd;
        }
      } else {
        deltaSuppressedReason =
          'Prior completed candle was >10 minutes before blockTime; percentage gap omitted because it reflects elapsed market drift rather than isolated look-ahead.';
      }
    }
  }

  const probeCountText =
    naivePoolPreTxCandlesCount === null
      ? 'diagnostic pre-tx OHLCV probe was unavailable'
      : `CoinGecko returned ${naivePoolPreTxCandlesCount} completed pre-tx candle(s) for it`;

  let failureReason: string | null = null;
  if (trapType === 'POST_TX_POOL' && naiveTopPool) {
    failureReason =
      `Today's #1 pool (${naiveTopPool.dex} ${naiveTopPool.name}) was created at ` +
      `${naiveTopPool.poolCreatedAtUtc}, after tx blockTime ${blockTimeUtc}. ` +
      `For that pool, ${probeCountText}; a naïve top-pool lookup fails or risks falling back to post-tx pricing.`;
  } else if (trapType === 'UNKNOWN_POOL_CREATION' && naiveTopPool) {
    failureReason =
      `Today's #1 pool (${naiveTopPool.dex} ${naiveTopPool.name}) is missing pool_created_at metadata, so pre-tx existence at ${blockTimeUtc} could not be confirmed.`;
  } else if (trapType === 'LOOK_AHEAD_CANDLE' && selectedLookAhead) {
    failureReason =
      `A naïve before_timestamp query on ${selectedLookAhead.dex} ${selectedLookAhead.poolName} returned the containing 1m candle (${selectedLookAhead.candleStartUtc} → ${selectedLookAhead.candleCloseUtc}), which crosses ${blockTimeUtc} and may include trades at or after the transaction.`;
  } else if (trapType === 'POST_TX_POOL_AND_LOOK_AHEAD' && naiveTopPool && selectedLookAhead) {
    failureReason =
      `Two timing traps avoided: (1) Today's #1 pool (${naiveTopPool.dex} ${naiveTopPool.name}, created ${naiveTopPool.poolCreatedAtUtc}) did not exist at ${blockTimeUtc}; and (2) the containing 1m candle (${selectedLookAhead.candleStartUtc} → ${selectedLookAhead.candleCloseUtc}) in ${selectedLookAhead.dex} ${selectedLookAhead.poolName} crosses blockTime and may include trades at or after the transaction.`;
  }

  const naiveComparison: NaiveComparison = {
    trapType,
    naivePoolAddress: naiveTopPool?.address ?? null,
    naivePoolName: naiveTopPool?.name ?? null,
    naivePoolDex: naiveTopPool?.dex ?? null,
    naivePoolCreatedAtUtc: naiveTopPool?.poolCreatedAtUtc ?? null,
    naivePoolCurrentSpotUsd: naiveTopPool?.currentTokenPriceUsd ?? null,
    naivePoolPreTxCandlesCount,
    failureReason,
    excludedLookAheadCandles: allExcludedLookAhead,
    naiveLookAheadPoolAddress: selectedLookAhead?.poolAddress ?? null,
    naiveLookAheadPoolName: selectedLookAhead?.poolName ?? null,
    naiveLookAheadPoolDex: selectedLookAhead?.dex ?? null,
    naiveHistoricalPriceUsd,
    naiveHistoricalValueUsd,
    naiveCandleStartUtc,
    naiveCandleCloseUtc,
    deltaUsdPerToken,
    deltaTotalValueUsd,
    deltaPct,
    deltaSuppressedReason,
  };

  const poolDiscovery: PoolDiscoverySummary = {
    pagesChecked,
    maxPagesLimit: MAX_POOL_PAGES,
    discoveryTruncated,
    totalPoolsChecked: allCandidates.length,
    rejectedPostTxCount,
    rejectedUnknownCreationCount,
    rejectedPostTxPools,
    eligiblePreTxPoolsCount: eligiblePreTxPools.length,
    probedPreTxPoolsCount: poolsToProbe.length,
    unprobedEligiblePoolsCount,
    eligiblePreTxPools,
  };

  return {
    symbol: tokenMeta?.symbol ?? null,
    name: tokenMeta?.name ?? null,
    poolDiscovery,
    naiveComparison,
    evidence,
  };
}
