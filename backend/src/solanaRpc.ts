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

export interface RpcParsedTransaction {
  slot: number;
  blockTime: number | null;
  meta: {
    err: unknown | null;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: RpcTokenBalance[];
    postTokenBalances?: RpcTokenBalance[];
    loadedAddresses?: {
      writable?: string[];
      readonly?: string[];
    };
  } | null;
  transaction?: {
    message?: {
      accountKeys?: Array<string | { pubkey: string }>;
    };
  };
}

export class SolanaRpcClient {
  private readonly rpcUrl: string;

  constructor(rpcUrl: string) {
    this.rpcUrl = rpcUrl;
  }

  async getTransaction(signature: string): Promise<RpcParsedTransaction | null> {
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
              maxSupportedTransactionVersion: 0,
            },
          ],
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new EvaluationError(
        'UPSTREAM_ERROR',
        `Solana RPC request failed: ${sanitizeSecretError(err, [this.rpcUrl])}`,
        502
      );
    }

    if (!response.ok) {
      throw new EvaluationError(
        'UPSTREAM_ERROR',
        `Solana RPC returned HTTP ${response.status}`,
        502
      );
    }

    let payload: { result?: RpcParsedTransaction | null; error?: { code?: number; message?: string } };
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      throw new EvaluationError('UPSTREAM_ERROR', 'Invalid JSON from Solana RPC', 502);
    }

    if (payload.error) {
      throw new EvaluationError(
        'UPSTREAM_ERROR',
        `Solana RPC error (${payload.error.code ?? 'unknown'}): ${sanitizeSecretError(
          payload.error.message ?? 'Unknown RPC error',
          [this.rpcUrl]
        )}`,
        502
      );
    }

    return payload.result ?? null;
  }
}
