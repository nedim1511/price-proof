import { RpcParsedTransaction, RpcTokenBalance } from './solanaRpc.js';
import {
  EvaluationError,
  ReceiptSummary,
  RecipientChoice,
  TxSummary,
} from './types.js';

export const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112';

export function formatTokenAmount(rawDelta: bigint, decimals: number): string {
  if (rawDelta === 0n) return '0';
  const sign = rawDelta < 0n ? '-' : '';
  const abs = rawDelta < 0n ? -rawDelta : rawDelta;
  if (decimals <= 0) {
    return `${sign}${abs.toString()}`;
  }
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  const frac = (abs % scale)
    .toString()
    .padStart(decimals, '0')
    .replace(/0+$/, '');
  return frac.length > 0 ? `${sign}${whole.toString()}.${frac}` : `${sign}${whole.toString()}`;
}

function resolveTokenProgram(programId?: string): 'SPL Token' | 'Token-2022' | 'Unknown' {
  if (programId === SPL_TOKEN_PROGRAM_ID) return 'SPL Token';
  if (programId === TOKEN_2022_PROGRAM_ID) return 'Token-2022';
  return 'Unknown';
}

function parseRawAmount(entry: RpcTokenBalance): bigint {
  const raw = entry.uiTokenAmount?.amount;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      'Transaction contains unparseable or confidential Token-2022 balance amounts that cannot be decoded via balance deltas.',
      422
    );
  }
  return BigInt(raw);
}

function parseValidatedTokenBalance(entry: RpcTokenBalance): {
  raw: bigint;
  owner: string;
  mint: string;
  decimals: number;
  tokenProgram: 'SPL Token' | 'Token-2022' | 'Unknown';
} {
  const raw = parseRawAmount(entry);
  const decimals = entry.uiTokenAmount?.decimals;
  if (typeof decimals !== 'number' || !entry.owner || !entry.mint) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      'Token balance entry is missing owner, mint, or decimals metadata.',
      422
    );
  }
  return {
    raw,
    owner: entry.owner,
    mint: entry.mint,
    decimals,
    tokenProgram: resolveTokenProgram(entry.programId),
  };
}

function computeNativeSolDelta(
  tx: RpcParsedTransaction,
  walletAddress: string
): string | null {
  const preBalances = tx.meta?.preBalances;
  const postBalances = tx.meta?.postBalances;
  const staticKeys = tx.transaction?.message?.accountKeys ?? [];
  if (!preBalances || !postBalances || staticKeys.length === 0) {
    return null;
  }
  const allKeys = [
    ...staticKeys.map((k) => (typeof k === 'string' ? k : k.pubkey)),
    ...(tx.meta?.loadedAddresses?.writable ?? []),
    ...(tx.meta?.loadedAddresses?.readonly ?? []),
  ];
  const idx = allKeys.indexOf(walletAddress);
  if (idx === -1 || idx >= preBalances.length || idx >= postBalances.length) {
    return null;
  }
  const delta = BigInt(postBalances[idx]) - BigInt(preBalances[idx]);
  return delta.toString();
}

export type DecodedTransactionResult =
  | {
      kind: 'DECODED';
      tx: TxSummary;
      receipt: Omit<ReceiptSummary, 'symbol' | 'name'>;
    }
  | {
      kind: 'RECIPIENT_SELECTION_REQUIRED';
      tx: TxSummary;
      recipientChoices: RecipientChoice[];
      message: string;
    };

interface AccountDeltaEntry {
  accountIndex: number;
  owner: string;
  mint: string;
  decimals: number;
  tokenProgram: 'SPL Token' | 'Token-2022' | 'Unknown';
  preRaw: bigint;
  postRaw: bigint;
}

interface OwnerMintDelta {
  owner: string;
  mint: string;
  decimals: number;
  tokenProgram: 'SPL Token' | 'Token-2022' | 'Unknown';
  deltaRaw: bigint;
}

export function decodeReceiptFromTransaction(
  tx: RpcParsedTransaction | null,
  signature: string,
  recipientWallet?: string
): DecodedTransactionResult {
  if (!tx) {
    throw new EvaluationError(
      'UNAVAILABLE_IN_RPC',
      'Transaction not found in configured Solana archival RPC history.',
      404
    );
  }

  if (!tx.meta) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      'Transaction metadata is unavailable in RPC response.',
      422
    );
  }

  if (tx.meta.err !== null && tx.meta.err !== undefined) {
    throw new EvaluationError(
      'FAILED_TRANSACTION',
      'On-chain transaction failed (meta.err !== null). No token balance transfer settled.',
      422,
      { rpcErr: tx.meta.err }
    );
  }

  if (tx.blockTime === null || tx.blockTime === undefined || !Number.isFinite(tx.blockTime)) {
    throw new EvaluationError(
      'MISSING_BLOCK_TIME',
      'Transaction blockTime is missing from RPC response; cannot anchor historical valuation timestamp.',
      422
    );
  }

  const txSummary: TxSummary = {
    signature,
    blockTime: tx.blockTime,
    blockTimeUtc: new Date(tx.blockTime * 1000).toISOString(),
    slot: tx.slot,
    status: 'SUCCESS',
    solscanUrl: `https://solscan.io/tx/${signature}`,
  };

  const preBalances = tx.meta.preTokenBalances ?? [];
  const postBalances = tx.meta.postTokenBalances ?? [];
  const byAccount = new Map<number, AccountDeltaEntry>();

  for (const pre of preBalances) {
    const parsed = parseValidatedTokenBalance(pre);
    byAccount.set(pre.accountIndex, {
      accountIndex: pre.accountIndex,
      owner: parsed.owner,
      mint: parsed.mint,
      decimals: parsed.decimals,
      tokenProgram: parsed.tokenProgram,
      preRaw: parsed.raw,
      postRaw: 0n,
    });
  }

  for (const post of postBalances) {
    const parsed = parseValidatedTokenBalance(post);
    const existing = byAccount.get(post.accountIndex);
    if (existing) {
      if (existing.owner !== parsed.owner || existing.mint !== parsed.mint) {
        throw new EvaluationError(
          'UNSUPPORTED_SHAPE',
          'Token account ownership or mint changed mid-transaction (e.g. SetAuthority), which is unsupported for simple balance-delta valuation.',
          422
        );
      }
      existing.postRaw = parsed.raw;
      if (existing.tokenProgram === 'Unknown') {
        existing.tokenProgram = parsed.tokenProgram;
      }
    } else {
      byAccount.set(post.accountIndex, {
        accountIndex: post.accountIndex,
        owner: parsed.owner,
        mint: parsed.mint,
        decimals: parsed.decimals,
        tokenProgram: parsed.tokenProgram,
        preRaw: 0n,
        postRaw: parsed.raw,
      });
    }
  }

  // Aggregate per (owner, mint) across all token accounts in case an owner holds multiple ATAs
  const byOwnerMint = new Map<string, OwnerMintDelta>();
  for (const acct of byAccount.values()) {
    const delta = acct.postRaw - acct.preRaw;
    if (delta === 0n) continue;
    const key = `${acct.owner}:${acct.mint}`;
    const existing = byOwnerMint.get(key);
    if (existing) {
      existing.deltaRaw += delta;
    } else {
      byOwnerMint.set(key, {
        owner: acct.owner,
        mint: acct.mint,
        decimals: acct.decimals,
        tokenProgram: acct.tokenProgram,
        deltaRaw: delta,
      });
    }
  }

  const allNonZero = [...byOwnerMint.values()].filter((d) => d.deltaRaw !== 0n);
  if (allNonZero.length === 0) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      'No net SPL or Token-2022 balance changes found in this transaction (for example, a native SOL-only transfer or instruction without token settlement).',
      422
    );
  }

  const ownersWithOutgoingSpl = new Set(
    allNonZero.filter((d) => d.deltaRaw < 0n).map((d) => d.owner)
  );

  const normalizedRecipient = recipientWallet?.trim() || undefined;

  if (!normalizedRecipient) {
    const allPositive = allNonZero.filter((d) => d.deltaRaw > 0n);
    if (allPositive.length === 0) {
      throw new EvaluationError(
        'UNSUPPORTED_SHAPE',
        'Transaction contains only outgoing or burned token balances with no positive SPL receipt.',
        422
      );
    }

    if (allPositive.length === 1) {
      const only = allPositive[0];
      if (ownersWithOutgoingSpl.has(only.owner)) {
        throw new EvaluationError(
          'UNSUPPORTED_SHAPE',
          `Multi-asset swap or round-trip detected for wallet ${only.owner}: wallet had both outgoing and incoming SPL token deltas in this transaction.`,
          422,
          { recipientWallet: only.owner, mint: only.mint }
        );
      }

      return {
        kind: 'DECODED',
        tx: txSummary,
        receipt: {
          recipientWallet: only.owner,
          mint: only.mint,
          decimals: only.decimals,
          netAmountUi: formatTokenAmount(only.deltaRaw, only.decimals),
          balanceDeltaRaw: only.deltaRaw.toString(),
          tokenProgram: only.tokenProgram,
          nativeSolDeltaLamports: computeNativeSolDelta(tx, only.owner),
          autoSelectedRecipient: true,
        },
      };
    }

    const recipientChoices: RecipientChoice[] = allPositive
      .map((d) => ({
        recipientWallet: d.owner,
        mint: d.mint,
        decimals: d.decimals,
        netAmountUi: formatTokenAmount(d.deltaRaw, d.decimals),
        balanceDeltaRaw: d.deltaRaw.toString(),
        tokenProgram: d.tokenProgram,
        hasOutgoingSplDelta: ownersWithOutgoingSpl.has(d.owner),
        isWrappedSol: d.mint === WRAPPED_SOL_MINT,
      }))
      .sort((a, b) => {
        if (a.hasOutgoingSplDelta !== b.hasOutgoingSplDelta) {
          return a.hasOutgoingSplDelta ? 1 : -1;
        }
        if (a.isWrappedSol !== b.isWrappedSol) {
          return a.isWrappedSol ? 1 : -1;
        }
        return Number(b.netAmountUi) - Number(a.netAmountUi);
      });

    return {
      kind: 'RECIPIENT_SELECTION_REQUIRED',
      tx: txSummary,
      recipientChoices,
      message: `Detected ${recipientChoices.length} positive SPL balance credits in this transaction. Select the recipient wallet you want to value.`,
    };
  }

  // Explicit recipientWallet supplied
  const walletDeltas = allNonZero.filter((d) => d.owner === normalizedRecipient);
  const walletPositive = walletDeltas.filter((d) => d.deltaRaw > 0n);
  const walletNegative = walletDeltas.filter((d) => d.deltaRaw < 0n);

  if (walletDeltas.length === 0) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      `Recipient wallet ${normalizedRecipient} had no SPL or Token-2022 token balance delta in this transaction.`,
      422
    );
  }

  if (walletPositive.length === 0 && walletNegative.length > 0) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      `Wallet ${normalizedRecipient} only had outgoing or burned SPL token balance changes in this transaction (no net receipt).`,
      422
    );
  }

  if (walletNegative.length > 0) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      `Unsupported multi-leg swap shape: wallet ${normalizedRecipient} both sent (${walletNegative
        .map((n) => `${formatTokenAmount(n.deltaRaw, n.decimals)} ${n.mint.slice(0, 6)}...`)
        .join(', ')}) and received SPL tokens in the same transaction rather than cleanly receiving a single token.`,
      422,
      {
        recipientWallet: normalizedRecipient,
        positiveMints: walletPositive.map((p) => p.mint),
        negativeMints: walletNegative.map((n) => n.mint),
      }
    );
  }

  if (walletPositive.length > 1) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      `Unsupported multi-asset receipt: wallet ${normalizedRecipient} received ${walletPositive.length} distinct SPL token mints in this single transaction.`,
      422,
      {
        recipientWallet: normalizedRecipient,
        mints: walletPositive.map((p) => p.mint),
      }
    );
  }

  const target = walletPositive[0];
  return {
    kind: 'DECODED',
    tx: txSummary,
    receipt: {
      recipientWallet: normalizedRecipient,
      mint: target.mint,
      decimals: target.decimals,
      netAmountUi: formatTokenAmount(target.deltaRaw, target.decimals),
      balanceDeltaRaw: target.deltaRaw.toString(),
      tokenProgram: target.tokenProgram,
      nativeSolDeltaLamports: computeNativeSolDelta(tx, normalizedRecipient),
      autoSelectedRecipient: false,
    },
  };
}
