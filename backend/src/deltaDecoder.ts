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

const SOL_BUY_OUTFLOW_THRESHOLD_LAMPORTS = -5_000_000n; // > 0.005 SOL (exceeds tx fee + ATA rent)
const SOL_SELL_INFLOW_THRESHOLD_LAMPORTS = 1_000_000n; // > 0.001 SOL received by SPL sender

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

function computeNativeSolDeltaBigInt(
  tx: RpcParsedTransaction,
  walletAddress: string
): bigint | null {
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
  return BigInt(postBalances[idx]) - BigInt(preBalances[idx]);
}

function detectSolSwapReason(
  tx: RpcParsedTransaction,
  recipientWallet: string,
  mint: string,
  allNonZero: OwnerMintDelta[]
): string | null {
  const recipientSolDelta = computeNativeSolDeltaBigInt(tx, recipientWallet);
  const sameMintSenders = allNonZero.filter(
    (d) => d.mint === mint && d.deltaRaw < 0n && d.owner !== recipientWallet
  );

  // Pure SOL -> WSOL self-wrap (no counterparty sent WSOL, user converted own SOL)
  if (
    mint === WRAPPED_SOL_MINT &&
    sameMintSenders.length === 0 &&
    recipientSolDelta !== null &&
    recipientSolDelta < -1_000_000n
  ) {
    return 'Native SOL-to-WSOL self-wrap detected rather than an incoming token receipt.';
  }

  if (sameMintSenders.length > 0) {
    // Buy funded with native SOL: recipient spent >0.005 SOL while counterparty sent the token
    if (recipientSolDelta !== null && recipientSolDelta < SOL_BUY_OUTFLOW_THRESHOLD_LAMPORTS) {
      return 'Likely SOL-funded swap/purchase detected: recipient wallet had a material native SOL outflow (> 0.005 SOL) alongside an incoming SPL token credit from a counterparty.';
    }
    // Sell settled in native SOL: the SPL sender received native SOL (>0.001 SOL) in return
    for (const sender of sameMintSenders) {
      const senderSolDelta = computeNativeSolDeltaBigInt(tx, sender.owner);
      if (senderSolDelta !== null && senderSolDelta > SOL_SELL_INFLOW_THRESHOLD_LAMPORTS) {
        return 'Likely SOL-settled swap/sale detected: the token sender received native SOL in exchange for the transferred tokens.';
      }
    }
  }

  return null;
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

  if (!Array.isArray(tx.meta.preTokenBalances) || !Array.isArray(tx.meta.postTokenBalances)) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      'RPC response is missing preTokenBalances or postTokenBalances snapshots; cannot safely compute net balance deltas.',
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

  const preBalances = tx.meta.preTokenBalances;
  const postBalances = tx.meta.postTokenBalances;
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
  const positiveCountByOwner = new Map<string, number>();
  for (const d of allNonZero) {
    if (d.deltaRaw > 0n) {
      positiveCountByOwner.set(d.owner, (positiveCountByOwner.get(d.owner) ?? 0) + 1);
    }
  }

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

      const solSwapReason = detectSolSwapReason(tx, only.owner, only.mint, allNonZero);
      if (solSwapReason) {
        throw new EvaluationError('UNSUPPORTED_SHAPE', solSwapReason, 422, {
          recipientWallet: only.owner,
          mint: only.mint,
        });
      }

      const nativeSolDelta = computeNativeSolDeltaBigInt(tx, only.owner);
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
          nativeSolDeltaLamports: nativeSolDelta !== null ? nativeSolDelta.toString() : null,
          autoSelectedRecipient: true,
        },
      };
    }

    const recipientChoices: RecipientChoice[] = allPositive
      .map((d) => {
        const hasOutgoing = ownersWithOutgoingSpl.has(d.owner);
        const hasMultiplePositiveMints = (positiveCountByOwner.get(d.owner) ?? 0) > 1;
        const solSwapReason = detectSolSwapReason(tx, d.owner, d.mint, allNonZero);

        let ineligibleReason: string | undefined;
        if (hasOutgoing) {
          ineligibleReason = 'Wallet also spent an SPL token in this transaction (swap leg).';
        } else if (hasMultiplePositiveMints) {
          ineligibleReason = 'Wallet received multiple distinct SPL mints in one transaction.';
        } else if (solSwapReason) {
          ineligibleReason = solSwapReason;
        }

        return {
          recipientWallet: d.owner,
          mint: d.mint,
          decimals: d.decimals,
          netAmountUi: formatTokenAmount(d.deltaRaw, d.decimals),
          balanceDeltaRaw: d.deltaRaw.toString(),
          tokenProgram: d.tokenProgram,
          hasOutgoingSplDelta: hasOutgoing,
          isWrappedSol: d.mint === WRAPPED_SOL_MINT,
          selectable: ineligibleReason === undefined,
          ineligibleReason,
        };
      })
      .sort((a, b) => {
        if (a.selectable !== b.selectable) return a.selectable ? -1 : 1;
        if (a.isWrappedSol !== b.isWrappedSol) return a.isWrappedSol ? 1 : -1;
        return Number(b.netAmountUi) - Number(a.netAmountUi);
      });

    return {
      kind: 'RECIPIENT_SELECTION_REQUIRED',
      tx: txSummary,
      recipientChoices,
      message: `Detected ${recipientChoices.length} positive SPL balance credits in this transaction. Select an eligible recipient wallet to value.`,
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
  const solSwapReason = detectSolSwapReason(tx, normalizedRecipient, target.mint, allNonZero);
  if (solSwapReason) {
    throw new EvaluationError('UNSUPPORTED_SHAPE', solSwapReason, 422, {
      recipientWallet: normalizedRecipient,
      mint: target.mint,
    });
  }

  const nativeSolDelta = computeNativeSolDeltaBigInt(tx, normalizedRecipient);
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
      nativeSolDeltaLamports: nativeSolDelta !== null ? nativeSolDelta.toString() : null,
      autoSelectedRecipient: false,
    },
  };
}
