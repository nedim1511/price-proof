import { TtlCache } from './cache.js';
import { MarketDataClient } from './coingeckoClient.js';
import { decodeReceiptFromTransaction } from './deltaDecoder.js';
import { SolanaRpcClient } from './solanaRpc.js';
import {
  EvaluateSuccessResponse,
  EvaluationError,
  ValuationWorkpaper,
} from './types.js';
import { isValidSolanaAddress, isValidSolanaSignature } from './validation.js';
import { runHistoricalValuation } from './valuationEngine.js';

const DISCLAIMER =
  'PriceProofs provides informational historical market evidence only. Not tax, accounting, or legal advice. Unresolved rows intentionally omit price and USD value rather than substituting $0.';

export class EvaluateService {
  private readonly rpc: SolanaRpcClient;
  private readonly marketData: MarketDataClient;
  private readonly cache: TtlCache<EvaluateSuccessResponse>;
  private readonly inFlight = new Map<string, Promise<EvaluateSuccessResponse>>();

  constructor(
    rpc: SolanaRpcClient,
    marketData: MarketDataClient,
    cache: TtlCache<EvaluateSuccessResponse>
  ) {
    this.rpc = rpc;
    this.marketData = marketData;
    this.cache = cache;
  }

  async evaluate(
    rawSignature: unknown,
    rawRecipientWallet?: unknown,
    signal?: AbortSignal
  ): Promise<EvaluateSuccessResponse> {
    const signature = typeof rawSignature === 'string' ? rawSignature.trim() : '';
    if (
      rawRecipientWallet !== undefined &&
      rawRecipientWallet !== null &&
      typeof rawRecipientWallet !== 'string'
    ) {
      throw new EvaluationError(
        'INVALID_INPUT',
        'recipientWallet must be a base58 Solana address string when provided.',
        400
      );
    }
    const recipientWallet =
      typeof rawRecipientWallet === 'string' && rawRecipientWallet.trim().length > 0
        ? rawRecipientWallet.trim()
        : undefined;

    if (!isValidSolanaSignature(signature)) {
      throw new EvaluationError(
        'INVALID_INPUT',
        'Invalid Solana transaction signature (must be a valid 64-byte base58 signature).',
        400
      );
    }

    if (recipientWallet !== undefined && !isValidSolanaAddress(recipientWallet)) {
      throw new EvaluationError(
        'INVALID_INPUT',
        'Invalid Solana recipient wallet address (must be a valid 32-byte base58 public key).',
        400
      );
    }

    const cacheKey = `${signature}:${recipientWallet ?? ''}`;
    const cachedValue = this.cache.get(cacheKey);
    if (cachedValue) {
      if (cachedValue.kind === 'WORKPAPER') {
        return {
          ...cachedValue,
          meta: {
            ...cachedValue.meta,
            cached: true,
          },
        };
      }
      return cachedValue;
    }

    // Coalesce concurrent identical cache-miss evaluations to prevent quota stampedes
    const existingPromise = this.inFlight.get(cacheKey);
    if (existingPromise) {
      const sharedResult = await existingPromise;
      if (sharedResult.kind === 'WORKPAPER') {
        return {
          ...sharedResult,
          meta: { ...sharedResult.meta, cached: true },
        };
      }
      return sharedResult;
    }

    const runPromise = this.executePipeline(signature, recipientWallet, cacheKey, signal);
    this.inFlight.set(cacheKey, runPromise);
    try {
      return await runPromise;
    } finally {
      this.inFlight.delete(cacheKey);
    }
  }

  private async executePipeline(
    signature: string,
    recipientWallet: string | undefined,
    cacheKey: string,
    signal?: AbortSignal
  ): Promise<EvaluateSuccessResponse> {
    const tx = await this.rpc.getTransaction(signature, signal);
    const decoded = decodeReceiptFromTransaction(tx, signature, recipientWallet);

    if (decoded.kind === 'RECIPIENT_SELECTION_REQUIRED') {
      const selectionResponse: EvaluateSuccessResponse = {
        kind: 'RECIPIENT_SELECTION_REQUIRED',
        tx: decoded.tx,
        recipientChoices: decoded.recipientChoices,
        message: decoded.message,
      };
      this.cache.set(cacheKey, selectionResponse);
      return selectionResponse;
    }

    const engineOut = await runHistoricalValuation(
      this.marketData,
      {
        mint: decoded.receipt.mint,
        blockTime: decoded.tx.blockTime,
        blockTimeUtc: decoded.tx.blockTimeUtc,
        netAmountUi: decoded.receipt.netAmountUi,
        tokenProgram: decoded.receipt.tokenProgram,
        nativeSolDeltaLamports: decoded.receipt.nativeSolDeltaLamports,
      },
      signal
    );

    const workpaper: ValuationWorkpaper = {
      kind: 'WORKPAPER',
      tx: decoded.tx,
      receipt: {
        ...decoded.receipt,
        symbol: engineOut.symbol,
        name: engineOut.name,
      },
      poolDiscovery: engineOut.poolDiscovery,
      naiveComparison: engineOut.naiveComparison,
      evidence: engineOut.evidence,
      meta: {
        methodVersion: '1.0',
        retrievedAtUtc: new Date().toISOString(),
        cached: false,
        attribution: 'Data provided by CoinGecko',
        attributionUrl: 'https://www.coingecko.com/en/api',
        disclaimer: DISCLAIMER,
      },
    };

    this.cache.set(cacheKey, workpaper);
    return workpaper;
  }
}
