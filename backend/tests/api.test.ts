import assert from 'node:assert/strict';
import test from 'node:test';
import { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { TtlCache } from '../src/cache.js';
import { MarketDataClient } from '../src/coingeckoClient.js';
import { AppConfig, parsePositiveIntEnv } from '../src/config.js';
import { EvaluateService } from '../src/evaluateService.js';
import { SolanaRpcClient } from '../src/solanaRpc.js';
import { EvaluateSuccessResponse } from '../src/types.js';
import { isValidSolanaAddress, isValidSolanaSignature } from '../src/validation.js';

const testConfig: AppConfig = {
  host: '127.0.0.1',
  port: 0,
  trustProxy: false,
  frontendOrigins: ['http://localhost:4302'],
  solanaRpcUrl: 'https://mock-rpc.local/?api-key=secret-rpc-key',
  coingeckoApiKey: 'secret-cg-key',
  cacheTtlMs: 60_000,
  cacheMaxEntries: 50,
  rateLimitWindowMs: 60_000,
  rateLimitMaxPerWindow: 100,
  requestDeadlineMs: 10_000,
};

test('base58 validation checks decoded byte length (64-byte sig, 32-byte pubkey) and config rejects NaN', () => {
  const realSig =
    '3K1VREYWhSpXx6vquSqpbpFEERRaKcWtza1uAY9zVWPVXW6CJazRyUFsJGySSnnzhLVjtjKEvMXXMQXZt8hYr7dj';
  const realAddr = '4QXXp184iMKjL1ZTLrGtjMFvR2n2YhpUS1WypmzGaYB3';
  assert.equal(isValidSolanaSignature(realSig), true);
  assert.equal(isValidSolanaSignature('9'.repeat(96)), false); // decodes to > 64 bytes
  assert.equal(isValidSolanaAddress(realAddr), true);
  assert.equal(isValidSolanaAddress('z'.repeat(44)), false); // decodes to 33 bytes (> 32)

  process.env.TEST_BAD_INT = 'abc';
  assert.throws(() => parsePositiveIntEnv('TEST_BAD_INT', 10));
  delete process.env.TEST_BAD_INT;
});

test('Express HTTP API handles /health, /api/examples, input validation, in-flight coalescing, and caching', async () => {
  const sig =
    '3K1VREYWhSpXx6vquSqpbpFEERRaKcWtza1uAY9zVWPVXW6CJazRyUFsJGySSnnzhLVjtjKEvMXXMQXZt8hYr7dj';
  const mint = '63LfDmNb3MQ8mw9MtZ2To9bEA2M71kZUUGq5tiJxcqj9';
  const wallet = '4QXXp184iMKjL1ZTLrGtjMFvR2n2YhpUS1WypmzGaYB3';

  let rpcCalls = 0;
  const mockRpc = {
    async getTransaction() {
      rpcCalls++;
      await new Promise((r) => setTimeout(r, 30));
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
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));

  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const healthRes = await fetch(`${base}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; service: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.service, 'priceproofs-backend');

    const exRes = await fetch(`${base}/api/examples`);
    assert.equal(exRes.status, 200);
    const exJson = (await exRes.json()) as { examples: Array<{ slug: string }> };
    assert.equal(exJson.examples.length, 3);

    // Concurrent identical requests must coalesce into 1 upstream RPC call
    const [r1, r2] = await Promise.all([
      fetch(`${base}/api/evaluate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ signature: sig, recipientWallet: wallet }),
      }),
      fetch(`${base}/api/evaluate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ signature: sig, recipientWallet: wallet }),
      }),
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(rpcCalls, 1);

    const evalJson2 = (await r2.json()) as any;
    assert.equal(evalJson2.kind, 'WORKPAPER');
    assert.equal(evalJson2.evidence.status, 'OBSERVED');
    assert.equal(evalJson2.meta.cached, true);
    assert.equal(evalJson2.evidence.preTxWindowBasis, '60m');

    // Malformed JSON -> 400 INVALID_INPUT
    const malformedRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(malformedRes.status, 400);

    // Non-object JSON array -> 400
    const arrayBodyRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(['not-an-object']),
    });
    assert.equal(arrayBodyRes.status, 400);

    // Oversized payload > 32kb -> 413
    const bigRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: 'a'.repeat(40_000) }),
    });
    assert.equal(bigRes.status, 413);

    // Non-string recipientWallet -> 400
    const badWalletTypeRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: sig, recipientWallet: 12345 }),
    });
    assert.equal(badWalletTypeRes.status, 400);

    // Invalid assetKind -> 400
    const badKindRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ signature: sig, assetKind: 'invalid' }),
    });
    assert.equal(badKindRes.status, 400);

    // Mismatched mint returns 422 and does not collide with cached workpaper
    const wrongMintRes = await fetch(`${base}/api/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        signature: sig,
        mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      }),
    });
    assert.equal(wrongMintRes.status, 422);

    // Disallowed CORS origin -> 403
    const corsRes = await fetch(`${base}/health`, {
      headers: { origin: 'https://evil.example' },
    });
    assert.equal(corsRes.status, 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('rate limiter cannot be bypassed with spoofed X-Forwarded-For when trustProxy=false', async () => {
  const limitedConfig: AppConfig = {
    ...testConfig,
    trustProxy: false,
    rateLimitMaxPerWindow: 2,
  };
  const app = createApp({
    config: limitedConfig,
    evaluateService: new EvaluateService(
      {} as SolanaRpcClient,
      {} as MarketDataClient,
      new TtlCache(60_000, 10)
    ),
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    const statuses: number[] = [];
    for (let i = 1; i <= 4; i++) {
      const r = await fetch(`${base}/api/evaluate`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': `203.0.113.${i}`,
        },
        body: JSON.stringify({ signature: 'invalid' }),
      });
      statuses.push(r.status);
    }
    assert.deepEqual(statuses, [400, 400, 429, 429]);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
