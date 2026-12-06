import { MarketDataClient, RawPoolItem } from './coingeckoClient.js';
import {
  CandleRecord,
  EvidenceFlag,
  NaiveComparison,
  PoolCandidateRecord,
  PoolDiscoverySummary,
  TrapType,
  ValuationEvidence,
  ValuationStatus,
} from './types.js';

export const MAX_POOL_PAGES = 5;
export const POOLS_PER_PAGE = 20;
export const MAX_OHLCV_PROBES = 5;
export const FRESHNESS_MAX_SECONDS = 3600;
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
  tokenProgram: 'SPL Token' | 'Token-2022' | 'Unknown';
  nativeSolDeltaLamports: string | null;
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

function parsePoolCreatedAtEpoch(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000);
}

function buildCandleRecord(
  tuple: [number, number, number, number, number, number],
  blockTime: number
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
  const candleCloseEpoch = candleStartEpoch + 60;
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

  // Always preserve up to 3 top API-ranked eligible pools first
  for (const pool of eligible.slice(0, 3)) {
    selected.push(pool);
    seen.add(pool.address);
  }

  // Prefer active major-quote pools (SOL/USDC/USDT) for remaining probe slots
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

  // Fill any remaining slots strictly by API rank
  for (const pool of eligible) {
    if (selected.length >= maxProbes) break;
    if (seen.has(pool.address)) continue;
    selected.push(pool);
    seen.add(pool.address);
  }

  return selected;
}

function computeMultiPoolSpreadPct(
  outcomes: ProbedPoolOutcome[],
  selectedOutcome: ProbedPoolOutcome
): number | null {
  const selectedClose = selectedOutcome.latestValidCandle?.closeUsd;
  const selectedAge = selectedOutcome.candleAgeSeconds;
  if (!selectedClose || selectedClose <= 0 || selectedAge === null) return null;

  const isSelectedFresh = selectedAge <= FRESHNESS_MAX_SECONDS;
  const comparable = outcomes.filter((o) => {
    if (!o.latestValidCandle || o.candleAgeSeconds === null) return false;
    if (o.latestValidCandle.closeUsd <= 0) return false;
    if (isSelectedFresh) {
      return o.candleAgeSeconds <= FRESHNESS_MAX_SECONDS && o.recent60mVolumeUsd >= 5;
    }
    return o.candleAgeSeconds <= Math.max(selectedAge * 2, 7200) && o.allPriorCandlesVolumeUsd >= 5;
  });

  if (comparable.length < 2) return null;
  const closes = comparable.map((o) => o.latestValidCandle!.closeUsd);
  const minClose = Math.min(...closes);
  const maxClose = Math.max(...closes);
  return ((maxClose - minClose) / selectedClose) * 100;
}

export async function runHistoricalValuation(
  client: MarketDataClient,
  input: EngineInput
): Promise<EngineOutput> {
  const { mint, blockTime, blockTimeUtc, netAmountUi, tokenProgram, nativeSolDeltaLamports } = input;
  const netAmountNumeric = Number(netAmountUi);

  // 1. Fetch token metadata & paginated candidate pools (up to 5 pages)
  const tokenMetaPromise = client.getTokenMetadata(mint).catch(() => null);

  const discoveredRaw: RawPoolItem[] = [];
  const seenAddresses = new Set<string>();
  let pagesChecked = 0;

  for (let page = 1; page <= MAX_POOL_PAGES; page++) {
    const pageRows = await client.getTokenPoolsPage(mint, page);
    pagesChecked = page;
    for (const row of pageRows) {
      if (seenAddresses.has(row.address)) continue;
      seenAddresses.add(row.address);
      discoveredRaw.push(row);
    }
    if (pageRows.length < POOLS_PER_PAGE) {
      break;
    }
  }

  const tokenMeta = await tokenMetaPromise;

  // 2. Partition into rejected post-tx pools and eligible pre-tx pools
  const rejectedPostTxPools: PoolCandidateRecord[] = [];
  const eligiblePreTxPools: PoolCandidateRecord[] = [];
  const allCandidates: PoolCandidateRecord[] = [];

  discoveredRaw.forEach((raw, idx) => {
    const targetRole: 'base' | 'quote' | null =
      raw.baseTokenAddress === mint
        ? 'base'
        : raw.quoteTokenAddress === mint
          ? 'quote'
          : null;
    if (!targetRole) return;

    const poolCreatedAtEpoch = parsePoolCreatedAtEpoch(raw.poolCreatedAt);
    const poolCreatedAtUtc =
      poolCreatedAtEpoch !== null ? new Date(poolCreatedAtEpoch * 1000).toISOString() : null;

    const candidate: PoolCandidateRecord = {
      address: raw.address,
      name: raw.name,
      dex: raw.dex,
      poolCreatedAtUtc,
      poolCreatedAtEpoch,
      currentRank: idx + 1,
      baseTokenAddress: raw.baseTokenAddress,
      quoteTokenAddress: raw.quoteTokenAddress,
      targetRole,
      currentReserveUsd: raw.reserveInUsd,
      currentVolume24hUsd: raw.volume24hUsd,
      currentTokenPriceUsd: resolveCurrentTokenSpot(raw, targetRole),
    };
    allCandidates.push(candidate);

    if (poolCreatedAtEpoch === null) {
      candidate.rejectionReason = 'Missing pool_created_at timestamp; cannot verify pre-tx existence.';
      rejectedPostTxPools.push(candidate);
    } else if (poolCreatedAtEpoch > blockTime) {
      candidate.rejectionReason = `Created at ${poolCreatedAtUtc}, which is after transaction blockTime ${blockTimeUtc}.`;
      rejectedPostTxPools.push(candidate);
    } else {
      eligiblePreTxPools.push(candidate);
    }
  });

  // 3. Probe top eligible pre-tx pools (bounded to MAX_OHLCV_PROBES = 5)
  const poolsToProbe = selectPoolsToProbe(eligiblePreTxPools, MAX_OHLCV_PROBES);
  const probedOutcomes: ProbedPoolOutcome[] = [];
  const allExcludedLookAhead: Array<
    CandleRecord & { poolAddress: string; poolName: string; dex: string }
  > = [];

  const ohlcvResults = await Promise.all(
    poolsToProbe.map(async (candidate) => {
      const ohlcv = await client.getPoolMinuteOhlcv(candidate.address, mint, blockTime, 20);
      return { candidate, ohlcv };
    })
  );

  for (const { candidate, ohlcv } of ohlcvResults) {
    candidate.probedOhlcv = true;

    // Defense-in-depth check that CoinGecko returned candles denominated in our target mint
    if (ohlcv.baseAddress && ohlcv.baseAddress !== mint) {
      candidate.validPriorCandlesCount = 0;
      candidate.excludedLookAheadCandlesCount = 0;
      candidate.preTxWindowVolumeUsd = 0;
      candidate.latestValidCloseUsd = null;
      candidate.latestValidCandleCloseUtc = null;
      candidate.candleAgeSeconds = null;
      continue;
    }

    const parsedCandles = ohlcv.candles
      .map((c) => buildCandleRecord(c, blockTime))
      .filter((c): c is CandleRecord => c !== null)
      .sort((a, b) => b.candleStartEpoch - a.candleStartEpoch);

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

  // 4. Rank eligible probed pools by observed pre-transfer volume & freshness
  const outcomesWithValidCandle = probedOutcomes.filter((o) => o.latestValidCandle !== null);
  const freshOutcomes = outcomesWithValidCandle.filter(
    (o) => o.candleAgeSeconds !== null && o.candleAgeSeconds <= FRESHNESS_MAX_SECONDS
  );

  const rankedOutcomes = (freshOutcomes.length > 0 ? [...freshOutcomes] : [...outcomesWithValidCandle]).sort(
    (a, b) => {
      if (freshOutcomes.length > 0) {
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

  if (tokenProgram === 'Token-2022') {
    flags.push({
      code: 'TOKEN_2022_PROGRAM',
      severity: 'info',
      message: 'Token uses Token-2022 program; net credited amount was derived after any on-chain transfer fees.',
    });
  }

  if (nativeSolDeltaLamports !== null && BigInt(nativeSolDeltaLamports) < -5_000_000n) {
    flags.push({
      code: 'NATIVE_SOL_OUTFLOW_PRESENT',
      severity: 'info',
      message: 'Recipient wallet also had a native SOL outflow (> 0.005 SOL) in this transaction.',
    });
  }

  if (rejectedPostTxPools.length > 0) {
    flags.push({
      code: 'POST_TX_POOLS_REJECTED',
      severity: 'warning',
      message: `Rejected ${rejectedPostTxPools.length} pool(s) created after transaction timestamp (or missing pool_created_at).`,
    });
  }

  if (allExcludedLookAhead.length > 0) {
    flags.push({
      code: 'LOOK_AHEAD_CANDLE_EXCLUDED',
      severity: 'warning',
      message: `Excluded ${allExcludedLookAhead.length} containing minute candle(s) where candleStart + 60 > blockTime to prevent post-tx trade leakage.`,
    });
  }

  let evidence: ValuationEvidence;

  if (!selectedOutcome || !selectedOutcome.latestValidCandle) {
    const noEligiblePool = eligiblePreTxPools.length === 0;
    flags.push({
      code: noEligiblePool ? 'NO_ELIGIBLE_PRE_TX_POOL' : 'NO_PRIOR_COMPLETED_CANDLE',
      severity: 'critical',
      message: noEligiblePool
        ? `None of the ${allCandidates.length} checked pool(s) across ${pagesChecked} page(s) existed on or before ${blockTimeUtc}.`
        : `Checked ${poolsToProbe.length} eligible pre-tx pool(s), but none had any completed 1-minute candle closing on or before ${blockTimeUtc}.`,
    });

    evidence = {
      status: 'UNRESOLVED',
      statusReason: noEligiblePool
        ? 'No eligible pre-transaction DEX pool existed at blockTime among checked pools. Price and USD value are left blank.'
        : 'No completed pre-transfer 1-minute candle existed prior to blockTime in checked pools. Price and USD value are left blank.',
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
    const multiPoolSpreadPct = computeMultiPoolSpreadPct(outcomesWithValidCandle, selectedOutcome);

    if (selectedOutcome.candidate.targetRole === 'quote') {
      flags.push({
        code: 'TARGET_IS_QUOTE_TOKEN',
        severity: 'info',
        message: `Target mint is the quote asset in ${selectedOutcome.candidate.name}; CoinGecko OHLCV was queried with explicit token=${mint}.`,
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
      thinReasons.push(`${multiPoolSpreadPct.toFixed(1)}% spread across eligible pools (> ${MAX_MULTI_POOL_SPREAD_PCT}%)`);
      flags.push({
        code: 'MULTI_POOL_SPREAD_OVER_10_PCT',
        severity: 'warning',
        message: `Material cross-pool divergence: ${multiPoolSpreadPct.toFixed(2)}% price spread across eligible pre-tx pools.`,
      });
    }

    const status: ValuationStatus = isThin ? 'THIN_MARKET' : 'OBSERVED';
    const statusReason = isThin
      ? `Pre-transfer completed 1m candle observed, but flagged as THIN_MARKET: ${thinReasons.join('; ')}.`
      : `Strictly prior completed 1m candle observed within 60 minutes with $${windowVolumeUsd.toFixed(2)} USD pre-transfer volume and consistent pool pricing.`;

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
      multiPoolSpreadPct,
      recentPriorCandles: selectedOutcome.validPriorCandles.slice(0, 10),
      flags,
    };
  }

  // 6. Build Naïve vs. Defensible comparison
  const naiveTopPool = allCandidates[0] ?? null;
  let naivePoolPreTxCandlesCount: number | null = null;
  let topPoolWasRejected = false;

  if (naiveTopPool) {
    topPoolWasRejected =
      naiveTopPool.poolCreatedAtEpoch === null || naiveTopPool.poolCreatedAtEpoch > blockTime;
    if (topPoolWasRejected) {
      // Secondary diagnostic probe: verify whether today's #1 pool had any pre-tx OHLCV candles
      const naiveOhlcv = await client
        .getPoolMinuteOhlcv(naiveTopPool.address, mint, blockTime, 5)
        .catch(() => null);
      if (naiveOhlcv && (!naiveOhlcv.baseAddress || naiveOhlcv.baseAddress === mint)) {
        const validNaiveCandles = naiveOhlcv.candles
          .map((c) => buildCandleRecord(c, blockTime))
          .filter((c): c is CandleRecord => c !== null);
        naivePoolPreTxCandlesCount = validNaiveCandles.length;
      }
    } else {
      const probedNaive = probedOutcomes.find(
        (o) => o.candidate.address === naiveTopPool.address
      );
      if (probedNaive) {
        naivePoolPreTxCandlesCount =
          probedNaive.validPriorCandles.length + probedNaive.excludedLookAheadCandles.length;
      }
    }
  }

  // Pick the most relevant look-ahead candle from the selected pool or #1 pool (avoid mixing unrelated pools)
  const naiveTopProbed = naiveTopPool
    ? probedOutcomes.find((o) => o.candidate.address === naiveTopPool.address)
    : undefined;
  const relevantLookAhead =
    (selectedOutcome?.excludedLookAheadCandles[0]
      ? {
          ...selectedOutcome.excludedLookAheadCandles[0],
          poolAddress: selectedOutcome.candidate.address,
          poolName: selectedOutcome.candidate.name,
          dex: selectedOutcome.candidate.dex,
        }
      : null) ??
    (naiveTopProbed?.excludedLookAheadCandles[0]
      ? {
          ...naiveTopProbed.excludedLookAheadCandles[0],
          poolAddress: naiveTopProbed.candidate.address,
          poolName: naiveTopProbed.candidate.name,
          dex: naiveTopProbed.candidate.dex,
        }
      : null);

  let trapType: TrapType = 'NONE';
  if (topPoolWasRejected && relevantLookAhead) {
    trapType = 'POST_TX_POOL_AND_LOOK_AHEAD';
  } else if (topPoolWasRejected) {
    trapType = 'POST_TX_POOL';
  } else if (relevantLookAhead) {
    trapType = 'LOOK_AHEAD_CANDLE';
  }

  let naiveHistoricalPriceUsd: number | null = null;
  let naiveHistoricalValueUsd: number | null = null;
  let naiveCandleStartUtc: string | null = null;
  let naiveCandleCloseUtc: string | null = null;
  let deltaUsdPerToken: number | null = null;
  let deltaTotalValueUsd: number | null = null;
  let deltaPct: number | null = null;

  if (relevantLookAhead) {
    naiveHistoricalPriceUsd = relevantLookAhead.closeUsd;
    naiveCandleStartUtc = relevantLookAhead.candleStartUtc;
    naiveCandleCloseUtc = relevantLookAhead.candleCloseUtc;
    if (Number.isFinite(netAmountNumeric)) {
      naiveHistoricalValueUsd = netAmountNumeric * naiveHistoricalPriceUsd;
    }
    if (evidence.closePriceUsd !== null && evidence.closePriceUsd > 0) {
      deltaUsdPerToken = naiveHistoricalPriceUsd - evidence.closePriceUsd;
      deltaPct = (deltaUsdPerToken / evidence.closePriceUsd) * 100;
      if (naiveHistoricalValueUsd !== null && evidence.totalValueUsd !== null) {
        deltaTotalValueUsd = naiveHistoricalValueUsd - evidence.totalValueUsd;
      }
    }
  }

  let failureReason: string | null = null;
  if (trapType === 'POST_TX_POOL' && naiveTopPool) {
    failureReason =
      `Today's #1 pool (${naiveTopPool.dex} ${naiveTopPool.name}) was created at ` +
      `${naiveTopPool.poolCreatedAtUtc ?? 'unknown'}, after tx blockTime ${blockTimeUtc}. ` +
      `CoinGecko returned ${naivePoolPreTxCandlesCount ?? 0} pre-tx candles for it; a naïve top-pool lookup fails or falls back to post-tx pricing.`;
  } else if (trapType === 'LOOK_AHEAD_CANDLE' && relevantLookAhead) {
    failureReason =
      `A naïve before_timestamp query returned the containing 1m candle (${relevantLookAhead.candleStartUtc} → ${relevantLookAhead.candleCloseUtc}), which includes post-tx trades after ${blockTimeUtc}.`;
  } else if (trapType === 'POST_TX_POOL_AND_LOOK_AHEAD' && naiveTopPool && relevantLookAhead) {
    failureReason =
      `Two simultaneous traps avoided: (1) Today's #1 pool (${naiveTopPool.dex} ${naiveTopPool.name}, created ${naiveTopPool.poolCreatedAtUtc ?? 'unknown'}) did not exist at ${blockTimeUtc}; and (2) the containing 1m candle (${relevantLookAhead.candleStartUtc} → ${relevantLookAhead.candleCloseUtc}) in ${relevantLookAhead.dex} ${relevantLookAhead.poolName} crosses blockTime and leaked future trades.`;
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
    naiveHistoricalPriceUsd,
    naiveHistoricalValueUsd,
    naiveCandleStartUtc,
    naiveCandleCloseUtc,
    deltaUsdPerToken,
    deltaTotalValueUsd,
    deltaPct,
  };

  const poolDiscovery: PoolDiscoverySummary = {
    pagesChecked,
    maxPagesLimit: MAX_POOL_PAGES,
    totalPoolsChecked: allCandidates.length,
    rejectedPostTxCount: rejectedPostTxPools.length,
    rejectedPostTxPools,
    eligiblePreTxPoolsCount: eligiblePreTxPools.length,
    probedPreTxPoolsCount: poolsToProbe.length,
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
