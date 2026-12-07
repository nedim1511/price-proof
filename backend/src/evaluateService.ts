import { TtlCache } from './cache.js';
import { MarketDataClient } from './coingeckoClient.js';
import { decodeReceiptFromTransaction } from './deltaDecoder.js';
import { SolanaRpcClient } from './solanaRpc.js';
import {
  AssetKind,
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
    signal?: AbortSignal,
    rawMint?: unknown,
    rawAssetKind?: unknown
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
    if (rawMint !== undefined && rawMint !== null && typeof rawMint !== 'string') {
      throw new EvaluationError(
        'INVALID_INPUT',
        'mint must be a base58 Solana address string when provided.',
        400
      );
    }
    if (rawAssetKind !== undefined && rawAssetKind !== null && typeof rawAssetKind !== 'string') {
      throw new EvaluationError(
        'INVALID_INPUT',
        'assetKind must be "spl" or "native" when provided.',
        400
      );
    }
    const recipientWallet =
      typeof rawRecipientWallet === 'string' && rawRecipientWallet.trim().length > 0
        ? rawRecipientWallet.trim()
        : undefined;
    const mint =
      typeof rawMint === 'string' && rawMint.trim().length > 0 ? rawMint.trim() : undefined;
    const rawKindTrimmed =
      typeof rawAssetKind === 'string' && rawAssetKind.trim().length > 0
        ? rawAssetKind.trim()
        : undefined;
    let assetKind: AssetKind | undefined;
    if (rawKindTrimmed !== undefined) {
      if (rawKindTrimmed !== 'spl' && rawKindTrimmed !== 'native') {
        throw new EvaluationError(
          'INVALID_INPUT',
          'assetKind must be either "spl" or "native".',
          400
        );
      }
      assetKind = rawKindTrimmed;
    }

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

    if (mint !== undefined && !isValidSolanaAddress(mint)) {
      throw new EvaluationError(
        'INVALID_INPUT',
        'Invalid Solana token mint address (must be a valid 32-byte base58 public key).',
        400
      );
    }

    const cacheKey = `${signature}:${recipientWallet ?? ''}:${mint ?? ''}:${assetKind ?? ''}`;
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

    const runPromise = this.executePipeline(
      signature,
      recipientWallet,
      mint,
      assetKind,
      cacheKey,
      signal
    );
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
    targetMint: string | undefined,
    targetAssetKind: AssetKind | undefined,
    cacheKey: string,
    signal?: AbortSignal
  ): Promise<EvaluateSuccessResponse> {
    const tx = await this.rpc.getTransaction(signature, signal);
    const decoded = decodeReceiptFromTransaction(
      tx,
      signature,
      recipientWallet,
      targetMint,
      targetAssetKind
    );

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

    const valuationMint = decoded.receipt.pricingMint ?? decoded.receipt.mint;
    const engineOut = await runHistoricalValuation(
      this.marketData,
      {
        mint: valuationMint,
        blockTime: decoded.tx.blockTime,
        blockTimeUtc: decoded.tx.blockTimeUtc,
        netAmountUi: decoded.receipt.netAmountUi,
        tokenProgram: decoded.receipt.tokenProgram,
        nativeSolDeltaLamports: decoded.receipt.nativeSolDeltaLamports,
        eventType: decoded.receipt.eventType,
        direction: decoded.receipt.direction,
        counterpartySummary: decoded.receipt.counterpartySummary,
      },
      signal
    );

    const isNativeSol = decoded.receipt.tokenProgram === 'Native SOL';
    const isToken2022Native =
      decoded.receipt.pricingMint !== undefined &&
      decoded.receipt.pricingMint !== decoded.receipt.mint;
    const workpaper: ValuationWorkpaper = {
      kind: 'WORKPAPER',
      tx: decoded.tx,
      receipt: {
        ...decoded.receipt,
        symbol: isNativeSol ? 'SOL' : isToken2022Native ? 'WSOL' : engineOut.symbol,
        name: isNativeSol
          ? 'Solana'
          : isToken2022Native
            ? 'Wrapped SOL (Token-2022)'
            : engineOut.name,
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
