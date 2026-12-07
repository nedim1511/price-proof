import { EvaluationError } from './types.js';
import { sanitizeSecretError } from './validation.js';

export interface RpcUiTokenAmount {
  amount?: string;
  decimals?: number;
  uiAmount?: number | null;
  uiAmountString?: string;
}

export interface RpcTokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  programId?: string;
  uiTokenAmount?: RpcUiTokenAmount;
}

export interface RpcParsedInstruction {
  program?: string;
  programId?: string;
  parsed?: {
    type?: string;
    info?: Record<string, unknown>;
  };
}

export interface RpcInnerInstructionGroup {
  index: number;
  instructions: RpcParsedInstruction[];
}

export interface RpcParsedTransaction {
  slot: number;
  blockTime: number | null;
  meta: {
    err: unknown | null;
    fee?: number | string;
    preBalances?: Array<number | string>;
    postBalances?: Array<number | string>;
    preTokenBalances?: RpcTokenBalance[];
    postTokenBalances?: RpcTokenBalance[];
    innerInstructions?: RpcInnerInstructionGroup[];
    loadedAddresses?: {
      writable?: string[];
      readonly?: string[];
    };
  } | null;
  transaction?: {
    message?: {
      header?: {
        numRequiredSignatures?: number;
      };
      accountKeys?: Array<
        string | { pubkey: string; signer?: boolean; writable?: boolean; source?: string }
      >;
      instructions?: RpcParsedInstruction[];
    };
  };
}

export class SolanaRpcClient {
  private readonly rpcUrl: string;

  constructor(rpcUrl: string) {
    this.rpcUrl = rpcUrl;
  }

  async getTransaction(
    signature: string,
    signal?: AbortSignal
  ): Promise<RpcParsedTransaction | null> {
    const firstAttempt = await this.callGetTransaction(signature, 0, signal);
    if (firstAttempt.retryWithVersion1) {
      const retryAttempt = await this.callGetTransaction(signature, 1, signal);
      if (retryAttempt.error) {
        throw retryAttempt.error;
      }
      return retryAttempt.result ?? null;
    }
    if (firstAttempt.error) {
      throw firstAttempt.error;
    }
    return firstAttempt.result ?? null;
  }

  private async callGetTransaction(
    signature: string,
    maxSupportedTransactionVersion: number,
    outerSignal?: AbortSignal
  ): Promise<{
    result?: RpcParsedTransaction | null;
    retryWithVersion1?: boolean;
    error?: EvaluationError;
  }> {
    const timeoutSignal = AbortSignal.timeout(15_000);
    const signal = outerSignal
      ? AbortSignal.any([outerSignal, timeoutSignal])
      : timeoutSignal;

    let response: Response;
    try {
      response = await fetch(this.rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getTransaction',
          params: [
            signature,
            {
              encoding: 'jsonParsed',
              maxSupportedTransactionVersion,
            },
          ],
        }),
        signal,
      });
    } catch (err) {
      console.warn(
        '[priceproofs-backend] Solana RPC transport error:',
        sanitizeSecretError(err, [this.rpcUrl])
      );
      return {
        error: new EvaluationError(
          'UPSTREAM_ERROR',
          'Solana RPC request timed out or failed to connect.',
          502
        ),
      };
    }

    if (!response.ok) {
      console.warn(`[priceproofs-backend] Solana RPC HTTP ${response.status}`);
      return {
        error: new EvaluationError(
          'UPSTREAM_ERROR',
          `Solana RPC returned HTTP ${response.status}.`,
          502
        ),
      };
    }

    let payload: { result?: RpcParsedTransaction | null; error?: { code?: number; message?: string } };
    try {
      const rawText = await response.text();
      // Preserve lossless integer source strings for lamport balances exceeding IEEE-754 MAX_SAFE_INTEGER
      payload = JSON.parse(rawText, (_key, value: unknown, context?: { source?: string }) => {
        if (typeof value === 'number' && !Number.isSafeInteger(value) && context?.source) {
          return context.source;
        }
        return value;
      }) as typeof payload;
    } catch {
      return {
        error: new EvaluationError('UPSTREAM_ERROR', 'Invalid JSON from Solana RPC.', 502),
      };
    }

    if (payload.error) {
      if (maxSupportedTransactionVersion === 0 && payload.error.code === -32015) {
        return { retryWithVersion1: true };
      }
      console.warn(
        `[priceproofs-backend] Solana RPC error (${payload.error.code ?? 'unknown'}):`,
        sanitizeSecretError(payload.error.message ?? 'Unknown RPC error', [this.rpcUrl])
      );
      return {
        error: new EvaluationError(
          'UPSTREAM_ERROR',
          `Solana RPC returned error code ${payload.error.code ?? 'unknown'}.`,
          502
        ),
      };
    }

    return { result: payload.result ?? null };
  }
}
