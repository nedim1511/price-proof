import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MarketDataClient,
  RawOhlcvResponse,
  RawPoolItem,
  TokenMetadata,
} from '../src/coingeckoClient.js';
import { runHistoricalValuation } from '../src/valuationEngine.js';

const TARGET_MINT = 'ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82';
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const BLOCK_TIME = 1777118392; // 2026-04-25T11:59:52Z (minute starts at 1777118340)

function makeMockClient(opts: {
  poolsByPage?: Record<number, RawPoolItem[]>;
  ohlcvByPool?: Record<string, RawOhlcvResponse>;
  requestedTokens?: Array<{ pool: string; mint: string }>;
}): MarketDataClient {
  return {
    async getTokenMetadata(): Promise<TokenMetadata | null> {
      return {
        symbol: 'BOME',
        name: 'BOOK OF MEME',
        decimals: 6,
        imageUrl: null,
        coingeckoCoinId: 'book-of-meme',
      };
    },
    async getTokenPoolsPage(_mint: string, page: number): Promise<RawPoolItem[]> {
      return opts.poolsByPage?.[page] ?? [];
    },
    async getPoolMinuteOhlcv(pool: string, mint: string): Promise<RawOhlcvResponse> {
      opts.requestedTokens?.push({ pool, mint });
      return opts.ohlcvByPool?.[pool] ?? { baseAddress: mint, quoteAddress: SOL_MINT, candles: [] };
    },
  };
}

test('rejects post-tx pools, excludes look-ahead candle crossing blockTime, and ranks by pre-tx volume', async () => {
  const requestedTokens: Array<{ pool: string; mint: string }> = [];
  const client = makeMockClient({
    requestedTokens,
    poolsByPage: {
      1: [
        {
          id: 'solana_post_tx_pool',
          address: 'PostTxPool111',
          name: 'BOME / SOL',
          dex: 'raydium',
          poolCreatedAt: '2026-05-01T00:03:46Z', // AFTER 2026-04-25T11:59:52Z
          baseTokenAddress: TARGET_MINT,
          quoteTokenAddress: SOL_MINT,
          reserveInUsd: 7_900_000,
          volume24hUsd: 1_200_000,
          baseTokenPriceUsd: 0.00038,
          quoteTokenPriceUsd: 150,
          tokenPriceUsd: null,
        },
        {
          id: 'solana_low_pre_vol',
          address: 'OldPoolLowPreVol',
          name: 'BOME / SOL',
          dex: 'orca',
          poolCreatedAt: '2024-03-14T09:05:00Z',
          baseTokenAddress: TARGET_MINT,
          quoteTokenAddress: SOL_MINT,
          reserveInUsd: 50_000, // Higher today, lower pre-tx volume
          volume24hUsd: 100,
          baseTokenPriceUsd: 0.00052,
          quoteTokenPriceUsd: 150,
          tokenPriceUsd: null,
        },
        {
          id: 'solana_high_pre_vol',
          address: 'OldPoolHighPreVol',
          name: 'SOL / BOME',
          dex: 'meteora',
          poolCreatedAt: '2024-03-14T08:00:00Z',
          baseTokenAddress: SOL_MINT,
          quoteTokenAddress: TARGET_MINT, // Target is quote asset here!
          reserveInUsd: 5_000,
          volume24hUsd: 50,
          baseTokenPriceUsd: 150,
          quoteTokenPriceUsd: 0.00052,
          tokenPriceUsd: null,
        },
      ],
    },
    ohlcvByPool: {
      PostTxPool111: { baseAddress: TARGET_MINT, quoteAddress: SOL_MINT, candles: [] },
      OldPoolLowPreVol: {
        baseAddress: TARGET_MINT,
        quoteAddress: SOL_MINT,
        candles: [[1777118280, 0.00051, 0.00051, 0.00051, 0.00051, 30]],
      },
      OldPoolHighPreVol: {
        baseAddress: TARGET_MINT,
        quoteAddress: SOL_MINT,
        candles: [
          // Look-ahead containing candle: 1777118340 + 60 = 1777118400 > 1777118392! MUST be excluded!
          [1777118340, 0.00052, 0.00060, 0.00052, 0.00059, 450],
          // Strictly prior completed candle: 1777118280 + 60 = 1777118340 <= 1777118392
          [1777118280, 0.00050, 0.000505, 0.000499, 0.00050, 1200],
        ],
      },
    },
  });

  const out = await runHistoricalValuation(client, {
    mint: TARGET_MINT,
    blockTime: BLOCK_TIME,
    blockTimeUtc: new Date(BLOCK_TIME * 1000).toISOString(),
    netAmountUi: '10000',
    tokenProgram: 'SPL Token',
    nativeSolDeltaLamports: '0',
  });

  // Always passed explicit token=mint
  assert.ok(requestedTokens.every((r) => r.mint === TARGET_MINT));
  assert.equal(out.poolDiscovery.rejectedPostTxCount, 1);
  assert.equal(out.poolDiscovery.rejectedPostTxPools[0].address, 'PostTxPool111');
  assert.equal(out.evidence.status, 'OBSERVED');
  assert.equal(out.evidence.selectedPool, 'OldPoolHighPreVol');
  assert.equal(out.evidence.closePriceUsd, 0.0005);
  assert.equal(out.evidence.totalValueUsd, 5.0);
  assert.equal(out.evidence.candleAgeSeconds, 52); // 1777118392 - 1777118340
  assert.equal(out.naiveComparison.trapType, 'POST_TX_POOL_AND_LOOK_AHEAD');
  assert.equal(out.naiveComparison.excludedLookAheadCandles.length, 1);
  assert.equal(out.naiveComparison.naiveHistoricalPriceUsd, 0.00059);
  assert.ok(Math.abs((out.naiveComparison.deltaPct ?? 0) - 18) < 0.001);
});

test('marks THIN_MARKET when candle volume < $25 or candle is stale > 60 min', async () => {
  const client = makeMockClient({
    poolsByPage: {
      1: [
        {
          id: 'solana_thin',
          address: 'ThinPool111',
          name: 'BOME / SOL',
          dex: 'orca',
          poolCreatedAt: '2024-03-14T09:05:00Z',
          baseTokenAddress: TARGET_MINT,
          quoteTokenAddress: SOL_MINT,
          reserveInUsd: 234,
          volume24hUsd: 1.5,
          baseTokenPriceUsd: 0.00052,
          quoteTokenPriceUsd: 150,
          tokenPriceUsd: null,
        },
      ],
    },
    ohlcvByPool: {
      ThinPool111: {
        baseAddress: TARGET_MINT,
        quoteAddress: SOL_MINT,
        candles: [[1777118280, 0.00052, 0.00052, 0.00052, 0.00052, 0.45]],
      },
    },
  });

  const out = await runHistoricalValuation(client, {
    mint: TARGET_MINT,
    blockTime: BLOCK_TIME,
    blockTimeUtc: new Date(BLOCK_TIME * 1000).toISOString(),
    netAmountUi: '1000',
    tokenProgram: 'SPL Token',
    nativeSolDeltaLamports: null,
  });

  assert.equal(out.evidence.status, 'THIN_MARKET');
  assert.ok(out.evidence.flags.some((f) => f.code === 'LOW_PRE_TX_VOLUME_UNDER_25_USD'));
  assert.equal(out.evidence.closePriceUsd, 0.00052);
});

test('returns UNRESOLVED with blank price and totalValueUsd (never $0) when no pre-tx pool exists', async () => {
  const client = makeMockClient({
    poolsByPage: {
      1: [
        {
          id: 'solana_future',
          address: 'FuturePool111',
          name: 'NEW / SOL',
          dex: 'pumpswap',
          poolCreatedAt: '2026-05-01T00:00:00Z',
          baseTokenAddress: TARGET_MINT,
          quoteTokenAddress: SOL_MINT,
          reserveInUsd: 10_000,
          volume24hUsd: 5_000,
          baseTokenPriceUsd: 0.01,
          quoteTokenPriceUsd: 150,
          tokenPriceUsd: null,
        },
      ],
    },
    ohlcvByPool: {
      FuturePool111: { baseAddress: TARGET_MINT, quoteAddress: SOL_MINT, candles: [] },
    },
  });

  const out = await runHistoricalValuation(client, {
    mint: TARGET_MINT,
    blockTime: BLOCK_TIME,
    blockTimeUtc: new Date(BLOCK_TIME * 1000).toISOString(),
    netAmountUi: '500',
    tokenProgram: 'SPL Token',
    nativeSolDeltaLamports: null,
  });

  assert.equal(out.evidence.status, 'UNRESOLVED');
  assert.equal(out.evidence.closePriceUsd, null);
  assert.equal(out.evidence.totalValueUsd, null);
  assert.equal(out.naiveComparison.trapType, 'POST_TX_POOL');
});

test('ignores OHLCV payload if CoinGecko meta.base.address mismatches target mint', async () => {
  const client = makeMockClient({
    poolsByPage: {
      1: [
        {
          id: 'solana_quote_pool',
          address: 'QuotePool111',
          name: 'OTHER / TARGET',
          dex: 'orca',
          poolCreatedAt: '2024-03-14T09:05:00Z',
          baseTokenAddress: SOL_MINT,
          quoteTokenAddress: TARGET_MINT,
          reserveInUsd: 1000,
          volume24hUsd: 500,
          baseTokenPriceUsd: 150,
          quoteTokenPriceUsd: 0.0005,
          tokenPriceUsd: null,
        },
      ],
    },
    ohlcvByPool: {
      QuotePool111: {
        baseAddress: SOL_MINT, // Wrong denomination returned!
        quoteAddress: TARGET_MINT,
        candles: [[1777118280, 150, 151, 149, 150, 1000]],
      },
    },
  });

  const out = await runHistoricalValuation(client, {
    mint: TARGET_MINT,
    blockTime: BLOCK_TIME,
    blockTimeUtc: new Date(BLOCK_TIME * 1000).toISOString(),
    netAmountUi: '100',
    tokenProgram: 'SPL Token',
    nativeSolDeltaLamports: null,
  });

  assert.equal(out.evidence.status, 'UNRESOLVED');
  assert.equal(out.evidence.closePriceUsd, null);
  assert.ok(out.evidence.flags.some((f) => f.code === 'CANDLE_DENOMINATION_UNCONFIRMED'));
});

test('fails closed when CoinGecko meta.base.address is null/missing', async () => {
  const client = makeMockClient({
    poolsByPage: {
      1: [
        {
          id: 'solana_quote_null',
          address: 'QuotePoolNullMeta',
          name: 'SOL / TARGET',
          dex: 'orca',
          poolCreatedAt: '2024-03-14T09:05:00Z',
          baseTokenAddress: SOL_MINT,
          quoteTokenAddress: TARGET_MINT,
          reserveInUsd: 10000,
          volume24hUsd: 5000,
          baseTokenPriceUsd: 150,
          quoteTokenPriceUsd: 0.0005,
          tokenPriceUsd: null,
        },
      ],
    },
    ohlcvByPool: {
      QuotePoolNullMeta: {
        baseAddress: null,
        quoteAddress: null,
        candles: [[1777118280, 150, 151, 149, 150, 1000]],
      },
    },
  });

  const out = await runHistoricalValuation(client, {
    mint: TARGET_MINT,
    blockTime: BLOCK_TIME,
    blockTimeUtc: new Date(BLOCK_TIME * 1000).toISOString(),
    netAmountUi: '100',
    tokenProgram: 'SPL Token',
    nativeSolDeltaLamports: null,
  });

  assert.equal(out.evidence.status, 'UNRESOLVED');
  assert.equal(out.evidence.closePriceUsd, null);
  assert.ok(out.evidence.flags.some((f) => f.code === 'CANDLE_DENOMINATION_UNCONFIRMED'));
});

test('handles exact 60-minute volume, exact 10% spread boundary, sub-second pool_created_at, 24h cap, and unknown creation', async () => {
  // 1) 60 completed minutes of $1 each -> $60 total -> OBSERVED, and exact 10% spread (1.00 vs 1.10) is NOT > 10%
  const sixtyCandles: Array<[number, number, number, number, number, number]> = [];
  for (let i = 1; i <= 60; i++) {
    const start = 1777118340 - i * 60;
    sixtyCandles.push([start, 1.0, 1.0, 1.0, 1.0, 1.0]);
  }
  const client1 = makeMockClient({
    poolsByPage: {
      1: [
        {
          id: 'p_subsec',
          address: 'SubSecPostTx',
          name: 'T / SOL',
          dex: 'raydium',
          poolCreatedAt: new Date(BLOCK_TIME * 1000 + 500).toISOString(), // +0.5s after blockTime!
          baseTokenAddress: TARGET_MINT,
          quoteTokenAddress: SOL_MINT,
          reserveInUsd: 100_000,
          volume24hUsd: 50_000,
          baseTokenPriceUsd: 1,
          quoteTokenPriceUsd: 150,
          tokenPriceUsd: null,
        },
        {
          id: 'p_60m',
          address: 'Pool60Min',
          name: 'T / USDC',
          dex: 'orca',
          poolCreatedAt: '2025-01-01T00:00:00Z',
          baseTokenAddress: TARGET_MINT,
          quoteTokenAddress: SOL_MINT,
          reserveInUsd: 10_000,
          volume24hUsd: 5_000,
          baseTokenPriceUsd: 1,
          quoteTokenPriceUsd: 150,
          tokenPriceUsd: null,
        },
        {
          id: 'p_spread10',
          address: 'PoolSpread10',
          name: 'T / SOL',
          dex: 'meteora',
          poolCreatedAt: '2025-01-01T00:00:00Z',
          baseTokenAddress: TARGET_MINT,
          quoteTokenAddress: SOL_MINT,
          reserveInUsd: 10_000,
          volume24hUsd: 5_000,
          baseTokenPriceUsd: 1.1,
          quoteTokenPriceUsd: 150,
          tokenPriceUsd: null,
        },
      ],
    },
    ohlcvByPool: {
      SubSecPostTx: { baseAddress: TARGET_MINT, quoteAddress: SOL_MINT, candles: [] },
      Pool60Min: { baseAddress: TARGET_MINT, quoteAddress: SOL_MINT, candles: sixtyCandles },
      PoolSpread10: {
        baseAddress: TARGET_MINT,
        quoteAddress: SOL_MINT,
        candles: [[1777118280, 1.1, 1.1, 1.1, 1.1, 30]],
      },
    },
  });

  const out1 = await runHistoricalValuation(client1, {
    mint: TARGET_MINT,
    blockTime: BLOCK_TIME,
    blockTimeUtc: new Date(BLOCK_TIME * 1000).toISOString(),
    netAmountUi: '10',
    tokenProgram: 'SPL Token',
    nativeSolDeltaLamports: null,
  });

  assert.equal(out1.poolDiscovery.rejectedPostTxCount, 1); // SubSecPostTx rejected despite fractional second
  assert.equal(out1.evidence.status, 'OBSERVED');
  assert.equal(out1.evidence.selectedPool, 'Pool60Min');
  assert.equal(out1.evidence.preTxWindowVolumeUsd, 60);
  assert.equal(out1.evidence.multiPoolSpreadPct, 10);
  assert.equal(out1.evidence.comparablePoolsCount, 2);

  // 2) Candle > 24h old -> UNRESOLVED with CANDLE_EXCEEDED_24H_CAP
  const clientOld = makeMockClient({
    poolsByPage: {
      1: [
        {
          id: 'p_old',
          address: 'PoolOldCandle',
          name: 'T / SOL',
          dex: 'orca',
          poolCreatedAt: '2024-01-01T00:00:00Z',
          baseTokenAddress: TARGET_MINT,
          quoteTokenAddress: SOL_MINT,
          reserveInUsd: 1000,
          volume24hUsd: 10,
          baseTokenPriceUsd: 1,
          quoteTokenPriceUsd: 150,
          tokenPriceUsd: null,
        },
      ],
    },
    ohlcvByPool: {
      PoolOldCandle: {
        baseAddress: TARGET_MINT,
        quoteAddress: SOL_MINT,
        candles: [[BLOCK_TIME - 100_000, 1, 1, 1, 1, 500]],
      },
    },
  });

  const outOld = await runHistoricalValuation(clientOld, {
    mint: TARGET_MINT,
    blockTime: BLOCK_TIME,
    blockTimeUtc: new Date(BLOCK_TIME * 1000).toISOString(),
    netAmountUi: '10',
    tokenProgram: 'SPL Token',
    nativeSolDeltaLamports: null,
  });

  assert.equal(outOld.evidence.status, 'UNRESOLVED');
  assert.equal(outOld.evidence.closePriceUsd, null);
  assert.ok(outOld.evidence.flags.some((f) => f.code === 'CANDLE_EXCEEDED_24H_CAP'));

  // 3) Missing pool_created_at -> UNKNOWN_POOL_CREATION (not POST_TX_POOL)
  const clientUnknown = makeMockClient({
    poolsByPage: {
      1: [
        {
          id: 'p_unk',
          address: 'PoolUnknownCreated',
          name: 'T / SOL',
          dex: 'orca',
          poolCreatedAt: null,
          baseTokenAddress: TARGET_MINT,
          quoteTokenAddress: SOL_MINT,
          reserveInUsd: 1000,
          volume24hUsd: 10,
          baseTokenPriceUsd: 1,
          quoteTokenPriceUsd: 150,
          tokenPriceUsd: null,
        },
      ],
    },
    ohlcvByPool: {
      PoolUnknownCreated: { baseAddress: TARGET_MINT, quoteAddress: SOL_MINT, candles: [] },
    },
  });

  const outUnknown = await runHistoricalValuation(clientUnknown, {
    mint: TARGET_MINT,
    blockTime: BLOCK_TIME,
    blockTimeUtc: new Date(BLOCK_TIME * 1000).toISOString(),
    netAmountUi: '10',
    tokenProgram: 'SPL Token',
    nativeSolDeltaLamports: null,
  });

  assert.equal(outUnknown.naiveComparison.trapType, 'UNKNOWN_POOL_CREATION');
  assert.equal(outUnknown.poolDiscovery.rejectedPostTxCount, 0);
  assert.equal(outUnknown.poolDiscovery.rejectedUnknownCreationCount, 1);
});
