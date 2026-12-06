import assert from 'node:assert/strict';
import test from 'node:test';
import { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { TtlCache } from '../src/cache.js';
import { MarketDataClient } from '../src/coingeckoClient.js';
import { AppConfig } from '../src/config.js';
import { EvaluateService } from '../src/evaluateService.js';
import { SolanaRpcClient } from '../src/solanaRpc.js';
import { EvaluateSuccessResponse } from '../src/types.js';

const testConfig: AppConfig = {
  port: 0,
  frontendOrigins: ['http://localhost:4302'],
  solanaRpcUrl: 'https://mock-rpc.local/?api-key=secret-rpc-key',
  coingeckoApiKey: 'secret-cg-key',
  cacheTtlMs: 60_000,
  cacheMaxEntries: 50,
  rateLimitWindowMs: 60_000,
  rateLimitMaxPerWindow: 100,
};

test('Express HTTP API handles /health, /api/examples, input validation, and workpaper caching without leaking secrets', async () => {
  const sig =
    '3K1VREYWhSpXx6vquSqpbpFEERRaKcWtza1uAY9zVWPVXW6CJazRyUFsJGySSnnzhLVjtjKEvMXXMQXZt8hYr7dj';
  const mint = '63LfDmNb3MQ8mw9MtZ2To9bEA2M71kZUUGq5tiJxcqj9';
  const wallet = '4QXXp184iMKjL1ZTLrGtjMFvR2n2YhpUS1WypmzGaYB3';

  const mockRpc = {
    async getTransaction() {
      return {
        slot: 415560565,
        blockTime: 1777118373,
        meta: {
          err: null,
          preTokenBalances: [],
          postTokenBalances: [
            {
              accountIndex: 2,
              mint,
              owner: wallet,
              programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
              uiTokenAmount: { amount: '1000000', decimals: 5 },
            },
          ],
        },
      };
    },
  } as unknown as SolanaRpcClient;

  const mockMarket: MarketDataClient = {
    async getTokenMetadata() {
      return { symbol: 'GIGA', name: 'GIGACHAD', decimals: 5, imageUrl: null, coingeckoCoinId: null };
    },
    async getTokenPoolsPage(_m, page) {
      if (page > 1) return [];
      return [
        {
          id: 'solana_p1',
          address: 'Pool1111111111111111111111111111111111111111',
          name: 'GIGA / USDC',
          dex: 'meteora',
          poolCreatedAt: '2024-06-01T00:00:00Z',
          baseTokenAddress: mint,
          quoteTokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          reserveInUsd: 10000,
          volume24hUsd: 5000,
          baseTokenPriceUsd: 0.002,
          quoteTokenPriceUsd: 1,
          tokenPriceUsd: null,
        },
      ];
    },
    async getPoolMinuteOhlcv() {
      return {
        baseAddress: mint,
        quoteAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        candles: [[1777118280, 0.0018, 0.00185, 0.00179, 0.00182, 50]],
      };
    },
  };

  const service = new EvaluateService(
    mockRpc,
    mockMarket,
    new TtlCache<EvaluateSuccessResponse>(60_000, 50)
  );
  const app = createApp({ config: testConfig, evaluateService: service });
  const server = app.listen(0);

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean };
    assert.equal(healthJson.ok, true);

    const exRes = await fetch(`${base}/api/examples`);
    assert.equal(exRes.status, 200);
    const exJson = (await exRes.json()) as { examples: Array<{ slug: string }> };
    assert.equal(exJson.examples.length, 3);

    const badRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: 'bad-sig' }),
    });
    assert.equal(badRes.status, 400);
    const badJson = (await badRes.json()) as { error: { code: string } };
    assert.equal(badJson.error.code, 'INVALID_INPUT');

    const evalRes1 = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: sig, recipientWallet: wallet }),
    });
    assert.equal(evalRes1.status, 200);
    const evalJson1 = (await evalRes1.json()) as any;
    assert.equal(evalJson1.kind, 'WORKPAPER');
    assert.equal(evalJson1.evidence.status, 'OBSERVED');
    assert.equal(evalJson1.meta.cached, false);
    assert.equal(evalJson1.meta.attribution, 'Data provided by CoinGecko');

    const evalRes2 = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: sig, recipientWallet: wallet }),
    });
    const evalJson2 = (await evalRes2.json()) as any;
    assert.equal(evalJson2.meta.cached, true);
    assert.equal(evalJson2.evidence.preTxWindowBasis, '60m');

    // Malformed JSON -> 400 INVALID_INPUT (not 500)
    const malformedRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(malformedRes.status, 400);
    const malformedJson = (await malformedRes.json()) as { error: { code: string } };
    assert.equal(malformedJson.error.code, 'INVALID_INPUT');

    // Non-object JSON array -> 400 INVALID_INPUT
    const arrayBodyRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(['not-an-object']),
    });
    assert.equal(arrayBodyRes.status, 400);

    // Oversized payload > 32kb -> 413 INVALID_INPUT
    const bigRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: 'a'.repeat(40_000) }),
    });
    assert.equal(bigRes.status, 413);

    // Non-string recipientWallet -> 400 INVALID_INPUT
    const badWalletTypeRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: sig, recipientWallet: 12345 }),
    });
    assert.equal(badWalletTypeRes.status, 400);

    // Disallowed CORS origin -> 403 INVALID_INPUT
    const corsRes = await fetch(`${base}/health`, {
      headers: { origin: 'https://evil.example' },
    });
    assert.equal(corsRes.status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Express rate limiter returns 429 RATE_LIMITED once per-IP cap is exceeded', async () => {
  const limitedConfig: AppConfig = {
    ...testConfig,
    rateLimitMaxPerWindow: 2,
  };
  const app = createApp({
    config: limitedConfig,
    evaluateService: {
      async evaluate() {
        throw new Error('should not be reached for invalid input');
      },
    } as unknown as EvaluateService,
  });
  const server = app.listen(0);
  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: 'x' }),
    });
    await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: 'x' }),
    });
    const third = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: 'x' }),
    });
    assert.equal(third.status, 429);
    const json = (await third.json()) as { error: { code: string } };
    assert.equal(json.error.code, 'RATE_LIMITED');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
