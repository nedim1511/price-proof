import {
  RpcParsedInstruction,
  RpcParsedTransaction,
  RpcTokenBalance,
} from './solanaRpc.js';
import {
  AssetKind,
  EvaluationError,
  LegDirection,
  ReceiptSummary,
  RecipientChoice,
  RelatedLeg,
  TokenProgramLabel,
  TransactionEventType,
  TxSummary,
} from './types.js';

export const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
export const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112';
export const TOKEN_2022_NATIVE_MINT = '9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

const MAJOR_QUOTE_MINTS = new Set([
  WRAPPED_SOL_MINT,
  TOKEN_2022_NATIVE_MINT,
  USDC_MINT,
  USDT_MINT,
]);

// Standard Solana mainnet Jito MEV tip accounts
const JITO_TIP_ACCOUNTS = new Set([
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
  'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
  'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAzbKUi5KVmc',
  '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
]);

// Known Solana DEX / aggregator / AMM program IDs
const KNOWN_DEX_PROGRAMS = new Set([
  'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4', // Jupiter v6
  'JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcGuJB', // Jupiter v4
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', // Raydium AMM v4
  'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', // Raydium CLMM
  'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', // Raydium CPMM
  'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', // Meteora DLMM
  'Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB', // Meteora Pools
  'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG', // Meteora DAMM v2
  'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', // Orca Whirlpool
  '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', // Pump.fun
  'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA', // PumpSwap
  'PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY', // Phoenix
  '2wT8Yq49kHgDzXuPxZSaeLaH1qbmGXtEyPy64bL7aD3c', // Lifinity v2
]);

const ATA_RENT_LAMPORTS = 2_039_280n;
const MIN_TIED_SOL_TRADE_LAMPORTS = 100_000n; // 0.0001 SOL when tied to counterparty
const MIN_MINT_BURN_SOL_EXCHANGE_LAMPORTS = 1_000_000n; // 0.001 SOL for LST mint/burn

function isWrappedSolMint(mint: string): boolean {
  return mint === WRAPPED_SOL_MINT || mint === TOKEN_2022_NATIVE_MINT;
}

function absBigInt(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function parseLamportsBigInt(value: number | string, label: string): bigint {
  if (typeof value === 'string') {
    if (!/^\d+$/.test(value)) {
      throw new EvaluationError(
        'UNSUPPORTED_SHAPE',
        `Transaction contains an unparseable ${label} lamport value.`,
        422
      );
    }
    return BigInt(value);
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new EvaluationError(
      'UNSUPPORTED_SHAPE',
      `Transaction contains a ${label} lamport balance exceeding JavaScript safe integer precision; cannot guarantee exact native SOL deltas.`,
      422
    );
  }
  return BigInt(value);
}

export function formatTokenAmount(rawDelta: bigint, decimals: number): string {
  if (rawDelta === 0n) return '0';
  const sign = rawDelta < 0n ? '-' : '';
  const abs = absBigInt(rawDelta);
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

function formatShortMintLabel(mint: string, isNativeSol = false): string {
  if (isNativeSol) return 'SOL';
  if (isWrappedSolMint(mint)) return 'WSOL';
  if (mint === USDC_MINT) return 'USDC';
  if (mint === USDT_MINT) return 'USDT';
  return `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

function resolveTokenProgram(programId?: string): TokenProgramLabel {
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
  tokenProgram: TokenProgramLabel;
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

function extractAccountKeys(tx: RpcParsedTransaction): {
  staticPubkeys: string[];
  allKeys: string[];
  signers: Set<string>;
  feePayer: string | null;
} {
  const staticEntries = tx.transaction?.message?.accountKeys ?? [];
  const staticPubkeys = staticEntries.map((k) => (typeof k === 'string' ? k : k.pubkey));
  const allKeys = [
    ...staticPubkeys,
    ...(tx.meta?.loadedAddresses?.writable ?? []),
    ...(tx.meta?.loadedAddresses?.readonly ?? []),
  ];

  const signers = new Set<string>();
  for (const key of staticEntries) {
    if (typeof key !== 'string' && key.signer === true) {
      signers.add(key.pubkey);
    }
  }
  if (signers.size === 0 && staticPubkeys.length > 0) {
    const reqSigs = tx.transaction?.message?.header?.numRequiredSignatures;
    const count =
      typeof reqSigs === 'number' && Number.isInteger(reqSigs) && reqSigs > 0
        ? Math.min(reqSigs, staticPubkeys.length)
        : 1;
    for (let i = 0; i < count; i++) {
      signers.add(staticPubkeys[i]);
    }
  }

  return {
    staticPubkeys,
    allKeys,
    signers,
    feePayer: staticPubkeys[0] ?? null,
  };
}

interface InstructionAnalysis {
  hasParsedInstructions: boolean;
  hasKnownDexProgram: boolean;
  createdAccounts: Set<string>;
  rentPaidBySource: Map<string, bigint>;
  jitoTipsBySource: Map<string, bigint>;
  systemTransferNet: Map<string, bigint>;
  hasNonTipSystemTransfers: boolean;
  closeAccountDestinations: Set<string>;
}

function addMapBigInt(map: Map<string, bigint>, key: string, delta: bigint): void {
  map.set(key, (map.get(key) ?? 0n) + delta);
}

function analyzeInstructions(tx: RpcParsedTransaction): InstructionAnalysis {
  const flat: RpcParsedInstruction[] = [
    ...(tx.transaction?.message?.instructions ?? []),
    ...(tx.meta?.innerInstructions?.flatMap((g) => g.instructions ?? []) ?? []),
  ];

  let hasParsedInstructions = false;
  let hasKnownDexProgram = false;
  const createdAccounts = new Set<string>();
  const rentPaidBySource = new Map<string, bigint>();
  const jitoTipsBySource = new Map<string, bigint>();
  const systemTransferNet = new Map<string, bigint>();
  let hasNonTipSystemTransfers = false;
  const closeAccountDestinations = new Set<string>();

  for (const ix of flat) {
    if (ix.programId && KNOWN_DEX_PROGRAMS.has(ix.programId)) {
      hasKnownDexProgram = true;
    }
    if (!ix.parsed || typeof ix.parsed.type !== 'string') continue;
    hasParsedInstructions = true;

    const info = ix.parsed.info ?? {};
    const isSystem = ix.program === 'system' || ix.programId === SYSTEM_PROGRAM_ID;
    const isToken =
      ix.program === 'spl-token' ||
      ix.program === 'spl-token-2022' ||
      ix.programId === SPL_TOKEN_PROGRAM_ID ||
      ix.programId === TOKEN_2022_PROGRAM_ID;

    if (isSystem) {
      if (ix.parsed.type === 'transfer' || ix.parsed.type === 'transferWithSeed') {
        const source = typeof info.source === 'string' ? info.source : null;
        const dest = typeof info.destination === 'string' ? info.destination : null;
        const lamportsRaw = info.lamports;
        if (source && dest && (typeof lamportsRaw === 'number' || typeof lamportsRaw === 'string')) {
          const lamports = parseLamportsBigInt(lamportsRaw, 'instruction transfer');
          if (JITO_TIP_ACCOUNTS.has(dest)) {
            addMapBigInt(jitoTipsBySource, source, lamports);
          } else if (lamports > 0n) {
            hasNonTipSystemTransfers = true;
            addMapBigInt(systemTransferNet, source, -lamports);
            addMapBigInt(systemTransferNet, dest, lamports);
          }
        }
      } else if (ix.parsed.type === 'createAccount' || ix.parsed.type === 'createAccountWithSeed') {
        const source = typeof info.source === 'string' ? info.source : null;
        const newAccount = typeof info.newAccount === 'string' ? info.newAccount : null;
        const lamportsRaw = info.lamports;
        if (newAccount) {
          createdAccounts.add(newAccount);
        }
        if (source && (typeof lamportsRaw === 'number' || typeof lamportsRaw === 'string')) {
          const lamports = parseLamportsBigInt(lamportsRaw, 'createAccount rent');
          addMapBigInt(rentPaidBySource, source, lamports);
        }
      }
    } else if (isToken && ix.parsed.type === 'closeAccount') {
      const dest = typeof info.destination === 'string' ? info.destination : null;
      if (dest) {
        closeAccountDestinations.add(dest);
      }
    }
  }

  return {
    hasParsedInstructions,
    hasKnownDexProgram,
    createdAccounts,
    rentPaidBySource,
    jitoTipsBySource,
    systemTransferNet,
    hasNonTipSystemTransfers,
    closeAccountDestinations,
  };
}

interface NativeSolContext {
  rawSolDeltas: Map<string, bigint>;
  preBalances: Map<string, bigint>;
  postBalances: Map<string, bigint>;
  feeLamports: bigint;
  feePayer: string | null;
  ixAnalysis: InstructionAnalysis;
  tokenAccountAddresses: Set<string>;
}

function buildNativeSolContext(
  tx: RpcParsedTransaction,
  allKeys: string[],
  feePayer: string | null,
  ixAnalysis: InstructionAnalysis
): NativeSolContext {
  const rawSolDeltas = new Map<string, bigint>();
  const preMap = new Map<string, bigint>();
  const postMap = new Map<string, bigint>();
  const feeLamports =
    tx.meta?.fee !== undefined ? parseLamportsBigInt(tx.meta.fee, 'transaction fee') : 0n;

  const preBalances = tx.meta?.preBalances;
  const postBalances = tx.meta?.postBalances;
  if (preBalances && postBalances && allKeys.length > 0) {
    const count = Math.min(allKeys.length, preBalances.length, postBalances.length);
    for (let i = 0; i < count; i++) {
      const pre = parseLamportsBigInt(preBalances[i], 'preBalances');
      const post = parseLamportsBigInt(postBalances[i], 'postBalances');
      const key = allKeys[i];
      preMap.set(key, pre);
      postMap.set(key, post);
      const delta = post - pre;
      if (delta !== 0n) {
        rawSolDeltas.set(key, delta);
      }
    }
  }

  // Record token account pubkeys from preTokenBalances / postTokenBalances so we never treat ATA rent as a recipient
  const tokenAccountAddresses = new Set<string>();
  for (const tb of [...(tx.meta?.preTokenBalances ?? []), ...(tx.meta?.postTokenBalances ?? [])]) {
    if (tb.accountIndex >= 0 && tb.accountIndex < allKeys.length) {
      tokenAccountAddresses.add(allKeys[tb.accountIndex]);
    }
  }

  return {
    rawSolDeltas,
    preBalances: preMap,
    postBalances: postMap,
    feeLamports,
    feePayer,
    ixAnalysis,
    tokenAccountAddresses,
  };
}

function feeAdjustedSolDelta(wallet: string, ctx: NativeSolContext): bigint | null {
  const raw = ctx.rawSolDeltas.get(wallet);
  if (raw === undefined) {
    // Fee payer with 0 raw delta actually received feeLamports from elsewhere
    if (wallet === ctx.feePayer && ctx.feeLamports > 0n && ctx.preBalances.has(wallet)) {
      return ctx.feeLamports;
    }
    return null;
  }
  return wallet === ctx.feePayer ? raw + ctx.feeLamports : raw;
}

function isCreatedOrTipAccount(account: string, ctx: NativeSolContext): boolean {
  if (JITO_TIP_ACCOUNTS.has(account)) return true;
  if (ctx.ixAnalysis.createdAccounts.has(account)) return true;
  if (ctx.tokenAccountAddresses.has(account)) return true;
  const pre = ctx.preBalances.get(account);
  if (pre === 0n) return true;
  return false;
}

/**
 * Reconciled SOL principal change for `wallet`, removing transaction fee (for feePayer),
 * attributable Jito tips, and createAccount rent paid by `wallet`.
 */
function reconciledSolTradeDelta(wallet: string, ctx: NativeSolContext): bigint | null {
  const adj = feeAdjustedSolDelta(wallet, ctx);
  if (adj === null) return null;

  let reconciled = adj;
  // Remove attributable Jito tips paid by this wallet
  const ixTip = ctx.ixAnalysis.jitoTipsBySource.get(wallet) ?? 0n;
  if (ixTip > 0n) {
    reconciled += ixTip;
  } else if (!ctx.ixAnalysis.hasParsedInstructions && wallet === ctx.feePayer) {
    // Balance-only fallback: if a Jito tip account gained SOL and no instructions are present, credit back tip
    let tipSum = 0n;
    for (const [acct, delta] of ctx.rawSolDeltas.entries()) {
      if (JITO_TIP_ACCOUNTS.has(acct) && delta > 0n) {
        tipSum += delta;
      }
    }
    if (tipSum > 0n && reconciled < 0n) {
      reconciled = reconciled + tipSum > 0n ? 0n : reconciled + tipSum;
    }
  }

  // Remove attributable createAccount rent paid by this wallet
  const ixRent = ctx.ixAnalysis.rentPaidBySource.get(wallet) ?? 0n;
  if (ixRent > 0n) {
    reconciled += ixRent;
  } else if (!ctx.ixAnalysis.hasParsedInstructions && reconciled < 0n) {
    // Balance-only fallback: credit back rent of newly created token accounts (pre === 0 && post === ATA_RENT_LAMPORTS)
    let createdAtaRent = 0n;
    for (const [acct, delta] of ctx.rawSolDeltas.entries()) {
      if (
        acct !== wallet &&
        delta > 0n &&
        ctx.preBalances.get(acct) === 0n &&
        (ctx.tokenAccountAddresses.has(acct) || delta === ATA_RENT_LAMPORTS)
      ) {
        createdAtaRent += delta;
      }
    }
    if (createdAtaRent > 0n) {
      reconciled = reconciled + createdAtaRent > 0n ? 0n : reconciled + createdAtaRent;
    }
  }

  return reconciled;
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
  tokenProgram: TokenProgramLabel;
  preRaw: bigint;
  postRaw: bigint;
}

interface OwnerMintDelta {
  owner: string;
  mint: string;
  decimals: number;
  tokenProgram: TokenProgramLabel;
  deltaRaw: bigint;
  isNativeSol: boolean;
  assetKind: AssetKind;
}

function getSameMintSenders(
  mint: string,
  excludeOwner: string,
  allNonZero: OwnerMintDelta[]
): OwnerMintDelta[] {
  return allNonZero.filter((d) => d.mint === mint && d.deltaRaw < 0n && d.owner !== excludeOwner);
}

function getSameMintReceivers(
  mint: string,
  excludeOwner: string,
  allNonZero: OwnerMintDelta[]
): OwnerMintDelta[] {
  return allNonZero.filter((d) => d.mint === mint && d.deltaRaw > 0n && d.owner !== excludeOwner);
}

function hasCounterpartySolBuySettlement(
  wallet: string,
  mint: string,
  allNonZero: OwnerMintDelta[],
  ctx: NativeSolContext
): boolean {
  const senders = getSameMintSenders(mint, wallet, allNonZero);
  if (senders.length === 0) return false;

  // 1. Token sender (pool authority / bonding curve PDA) received native SOL or WSOL
  for (const s of senders) {
    const senderSol = feeAdjustedSolDelta(s.owner, ctx);
    if (senderSol !== null && senderSol > MIN_TIED_SOL_TRADE_LAMPORTS) {
      return true;
    }
    if (
      allNonZero.some(
        (d) => d.owner === s.owner && isWrappedSolMint(d.mint) && d.deltaRaw > 0n
      )
    ) {
      return true;
    }
  }

  // 2. Split-vault DEX: another account received WSOL while a known DEX program ran or another pool vault received WSOL
  if (
    allNonZero.some(
      (d) => d.owner !== wallet && isWrappedSolMint(d.mint) && d.deltaRaw > 0n
    )
  ) {
    return true;
  }

  // 3. Known DEX program ran and a pre-existing non-tip account gained SOL
  if (ctx.ixAnalysis.hasKnownDexProgram) {
    for (const [acct, delta] of ctx.rawSolDeltas.entries()) {
      if (
        acct !== wallet &&
        delta > MIN_TIED_SOL_TRADE_LAMPORTS &&
        !isCreatedOrTipAccount(acct, ctx)
      ) {
        return true;
      }
    }
  }

  return false;
}

function hasMintedSolExchangeSettlement(
  wallet: string,
  mint: string,
  allNonZero: OwnerMintDelta[],
  ctx: NativeSolContext
): boolean {
  // Token was minted (no counterparty sent this mint), e.g. SOL -> jitoSOL liquid staking
  const senders = getSameMintSenders(mint, wallet, allNonZero);
  if (senders.length > 0) return false;

  const tradeSol = reconciledSolTradeDelta(wallet, ctx);
  if (tradeSol === null || tradeSol > -MIN_MINT_BURN_SOL_EXCHANGE_LAMPORTS) {
    return false;
  }

  // Require a pre-existing non-tip counterparty account to receive SOL (e.g. stake pool reserve)
  for (const [acct, delta] of ctx.rawSolDeltas.entries()) {
    if (
      acct !== wallet &&
      delta >= MIN_MINT_BURN_SOL_EXCHANGE_LAMPORTS &&
      !isCreatedOrTipAccount(acct, ctx)
    ) {
      return true;
    }
  }
  return false;
}

function hasCounterpartySolSellSettlement(
  wallet: string,
  mint: string,
  allNonZero: OwnerMintDelta[],
  ctx: NativeSolContext
): boolean {
  const receivers = getSameMintReceivers(mint, wallet, allNonZero);
  if (receivers.length === 0) return false;

  for (const r of receivers) {
    // Receiver sent WSOL or another SPL token out
    if (allNonZero.some((d) => d.owner === r.owner && d.deltaRaw < 0n)) {
      return true;
    }
    // Receiver paid out native SOL
    const rSol = feeAdjustedSolDelta(r.owner, ctx);
    if (rSol !== null && rSol < -MIN_TIED_SOL_TRADE_LAMPORTS) {
      return true;
    }
  }

  // Split-vault DEX: one vault received the sold token while another vault sent out WSOL or SOL
  if (
    allNonZero.some(
      (d) => d.owner !== wallet && isWrappedSolMint(d.mint) && d.deltaRaw < 0n
    )
  ) {
    return true;
  }
  if (ctx.ixAnalysis.hasKnownDexProgram) {
    for (const [acct] of ctx.rawSolDeltas.entries()) {
      if (acct === wallet || isCreatedOrTipAccount(acct, ctx)) continue;
      const acctSol = feeAdjustedSolDelta(acct, ctx);
      if (acctSol !== null && acctSol < -MIN_TIED_SOL_TRADE_LAMPORTS) {
        return true;
      }
    }
  }

  return false;
}

function hasBurnedSolExchangeSettlement(
  wallet: string,
  mint: string,
  allNonZero: OwnerMintDelta[],
  ctx: NativeSolContext
): boolean {
  // Token was burned (no counterparty received this mint), e.g. jitoSOL -> SOL unstaking
  const receivers = getSameMintReceivers(mint, wallet, allNonZero);
  if (receivers.length > 0) return false;

  const tradeSol = reconciledSolTradeDelta(wallet, ctx);
  if (tradeSol === null || tradeSol < MIN_MINT_BURN_SOL_EXCHANGE_LAMPORTS) {
    return false;
  }

  // Require a pre-existing non-wallet account to pay out SOL (e.g. stake pool reserve)
  for (const [acct] of ctx.rawSolDeltas.entries()) {
    if (acct === wallet || isCreatedOrTipAccount(acct, ctx)) continue;
    const acctSol = feeAdjustedSolDelta(acct, ctx);
    if (acctSol !== null && acctSol <= -MIN_MINT_BURN_SOL_EXCHANGE_LAMPORTS) {
      return true;
    }
  }
  return false;
}

function hasCounterpartyInverseSplMatch(
  wallet: string,
  walletPos: OwnerMintDelta[],
  walletNeg: OwnerMintDelta[],
  allNonZero: OwnerMintDelta[]
): boolean {
  const posMints = new Set(walletPos.map((d) => d.mint));
  const negMints = new Set(walletNeg.map((d) => d.mint));

  const owners = new Set(allNonZero.map((d) => d.owner));
  for (const other of owners) {
    if (other === wallet) continue;
    const otherDeltas = allNonZero.filter((d) => d.owner === other);
    const otherSentWalletPos = otherDeltas.some((d) => d.deltaRaw < 0n && posMints.has(d.mint));
    const otherRecvdWalletNeg = otherDeltas.some((d) => d.deltaRaw > 0n && negMints.has(d.mint));
    if (otherSentWalletPos && otherRecvdWalletNeg) {
      return true;
    }
  }
  return false;
}

function classifyWalletEvent(
  wallet: string,
  chosen: OwnerMintDelta,
  allNonZero: OwnerMintDelta[],
  ctx: NativeSolContext
): TransactionEventType {
  const walletSplDeltas = allNonZero.filter((d) => d.owner === wallet);
  const walletPos = walletSplDeltas.filter((d) => d.deltaRaw > 0n);
  const walletNeg = walletSplDeltas.filter((d) => d.deltaRaw < 0n);

  if (chosen.isNativeSol) {
    if (allNonZero.length === 0) {
      return 'NATIVE_SOL_TRANSFER';
    }
    // Check if this wallet also had an opposite-direction SPL delta (SOL <-> Token swap/exchange)
    const hasOppositeSpl =
      (chosen.deltaRaw < 0n && walletPos.length > 0) ||
      (chosen.deltaRaw > 0n && walletNeg.length > 0);
    if (!hasOppositeSpl) {
      // Wallet received/sent native SOL alongside same-direction or unrelated SPL activity -> plain SOL transfer
      return 'NATIVE_SOL_TRANSFER';
    }
    // Check if it was a WSOL wrap/unwrap
    if (
      walletSplDeltas.length === 1 &&
      isWrappedSolMint(walletSplDeltas[0].mint) &&
      getSameMintSenders(walletSplDeltas[0].mint, wallet, allNonZero).length === 0 &&
      getSameMintReceivers(walletSplDeltas[0].mint, wallet, allNonZero).length === 0
    ) {
      return 'WRAP';
    }
    const oppositeSpl = chosen.deltaRaw < 0n ? walletPos : walletNeg;
    const isDexSwap =
      ctx.ixAnalysis.hasKnownDexProgram ||
      oppositeSpl.some((d) =>
        chosen.deltaRaw < 0n
          ? hasCounterpartySolBuySettlement(wallet, d.mint, allNonZero, ctx)
          : hasCounterpartySolSellSettlement(wallet, d.mint, allNonZero, ctx)
      );
    return isDexSwap ? 'SWAP' : 'EXCHANGE';
  }

  // SPL / Token-2022 leg
  if (walletPos.length > 0 && walletNeg.length > 0) {
    // Distinguish DEX swap from generic multi-asset exchange (e.g., LP deposit where LP token is minted)
    const isDexSwap =
      ctx.ixAnalysis.hasKnownDexProgram ||
      hasCounterpartyInverseSplMatch(wallet, walletPos, walletNeg, allNonZero);
    return isDexSwap ? 'SWAP' : 'EXCHANGE';
  }

  const tradeSol = reconciledSolTradeDelta(wallet, ctx);

  if (chosen.deltaRaw > 0n) {
    if (
      isWrappedSolMint(chosen.mint) &&
      getSameMintSenders(chosen.mint, wallet, allNonZero).length === 0 &&
      tradeSol !== null &&
      tradeSol < -MIN_TIED_SOL_TRADE_LAMPORTS
    ) {
      return 'WRAP';
    }
    if (
      tradeSol !== null &&
      tradeSol < -MIN_TIED_SOL_TRADE_LAMPORTS &&
      hasCounterpartySolBuySettlement(wallet, chosen.mint, allNonZero, ctx)
    ) {
      return 'SWAP';
    }
    if (hasMintedSolExchangeSettlement(wallet, chosen.mint, allNonZero, ctx)) {
      return 'EXCHANGE';
    }
    return 'RECEIPT';
  }

  // chosen.deltaRaw < 0n
  if (
    isWrappedSolMint(chosen.mint) &&
    getSameMintReceivers(chosen.mint, wallet, allNonZero).length === 0 &&
    tradeSol !== null &&
    tradeSol > MIN_TIED_SOL_TRADE_LAMPORTS
  ) {
    return 'WRAP';
  }
  if (
    tradeSol !== null &&
    tradeSol > MIN_TIED_SOL_TRADE_LAMPORTS &&
    hasCounterpartySolSellSettlement(wallet, chosen.mint, allNonZero, ctx)
  ) {
    return 'SWAP';
  }
  if (hasBurnedSolExchangeSettlement(wallet, chosen.mint, allNonZero, ctx)) {
    return 'EXCHANGE';
  }
  return 'TRANSFER_OUT';
}

function buildOtherLegs(
  wallet: string,
  chosen: OwnerMintDelta,
  eventType: TransactionEventType,
  allNonZero: OwnerMintDelta[],
  ctx: NativeSolContext
): RelatedLeg[] {
  const legs: RelatedLeg[] = [];
  for (const d of allNonZero) {
    if (d.owner !== wallet) continue;
    if (!chosen.isNativeSol && d.mint === chosen.mint) continue;
    legs.push({
      wallet: d.owner,
      mint: d.mint,
      decimals: d.decimals,
      amountUi: formatTokenAmount(absBigInt(d.deltaRaw), d.decimals),
      signedDeltaRaw: d.deltaRaw.toString(),
      direction: d.deltaRaw > 0n ? 'IN' : 'OUT',
      tokenProgram: d.tokenProgram,
      isNativeSol: false,
      assetKind: 'spl',
    });
  }

  // Include wallet's reconciled native SOL leg on SOL-paired swaps, exchanges, or wraps
  // Keep it distinct from any WSOL SPL leg so mixed WSOL + Native SOL funding preserves both legs.
  if (!chosen.isNativeSol && (eventType === 'SWAP' || eventType === 'EXCHANGE' || eventType === 'WRAP')) {
    const tradeSol = reconciledSolTradeDelta(wallet, ctx);
    const chosenDir: LegDirection = chosen.deltaRaw > 0n ? 'IN' : 'OUT';
    const isOppositeMaterialSol =
      tradeSol !== null &&
      ((chosenDir === 'IN' && tradeSol < -MIN_TIED_SOL_TRADE_LAMPORTS) ||
        (chosenDir === 'OUT' && tradeSol > MIN_TIED_SOL_TRADE_LAMPORTS));

    if (isOppositeMaterialSol && tradeSol !== null) {
      legs.push({
        wallet,
        mint: WRAPPED_SOL_MINT,
        decimals: 9,
        amountUi: formatTokenAmount(absBigInt(tradeSol), 9),
        signedDeltaRaw: tradeSol.toString(),
        direction: tradeSol > 0n ? 'IN' : 'OUT',
        tokenProgram: 'Native SOL',
        isNativeSol: true,
        assetKind: 'native',
      });
    }
  }

  return legs;
}

function buildCounterpartySummary(
  eventType: TransactionEventType,
  direction: LegDirection,
  otherLegs: RelatedLeg[],
  hasParsedInstructions: boolean
): string | null {
  if (eventType === 'WRAP') {
    return direction === 'IN' ? 'Wrapped native SOL to WSOL' : 'Unwrapped WSOL to native SOL';
  }
  if (eventType !== 'SWAP' && eventType !== 'EXCHANGE') {
    return null;
  }
  const oppositeDir: LegDirection = direction === 'IN' ? 'OUT' : 'IN';
  const oppositeLegs = otherLegs.filter((l) => l.direction === oppositeDir);
  if (oppositeLegs.length === 0) return null;

  const verb = oppositeDir === 'OUT' ? 'Sent' : 'Received';
  const parts = oppositeLegs.slice(0, 2).map((l) => {
    const approx = l.isNativeSol && !hasParsedInstructions ? '~' : '';
    return `${approx}${l.amountUi} ${formatShortMintLabel(l.mint, l.isNativeSol)}`;
  });
  const suffix = oppositeLegs.length > 2 ? ` +${oppositeLegs.length - 2} more` : '';
  return `${verb} ${parts.join(' + ')}${suffix}`;
}

function buildDecodedResult(
  txSummary: TxSummary,
  chosen: OwnerMintDelta,
  autoSelectedRecipient: boolean,
  allNonZero: OwnerMintDelta[],
  ctx: NativeSolContext
): DecodedTransactionResult {
  const direction: LegDirection = chosen.deltaRaw > 0n ? 'IN' : 'OUT';
  const eventType = classifyWalletEvent(chosen.owner, chosen, allNonZero, ctx);
  const otherLegs = buildOtherLegs(chosen.owner, chosen, eventType, allNonZero, ctx);
  const counterpartySummary = buildCounterpartySummary(
    eventType,
    direction,
    otherLegs,
    ctx.ixAnalysis.hasParsedInstructions
  );
  const rawNativeSolDelta = ctx.rawSolDeltas.get(chosen.owner) ?? null;
  const pricingMint =
    chosen.mint === TOKEN_2022_NATIVE_MINT ? WRAPPED_SOL_MINT : chosen.mint;

  return {
    kind: 'DECODED',
    tx: txSummary,
    receipt: {
      recipientWallet: chosen.owner,
      mint: chosen.mint,
      pricingMint,
      decimals: chosen.decimals,
      netAmountUi: formatTokenAmount(absBigInt(chosen.deltaRaw), chosen.decimals),
      balanceDeltaRaw: chosen.deltaRaw.toString(),
      tokenProgram: chosen.tokenProgram,
      nativeSolDeltaLamports: rawNativeSolDelta !== null ? rawNativeSolDelta.toString() : null,
      autoSelectedRecipient,
      eventType,
      direction,
      assetKind: chosen.assetKind,
      counterpartySummary,
      otherLegs,
    },
  };
}

function pickPrimarySwapLeg(
  positive: OwnerMintDelta[],
  negative: OwnerMintDelta[]
): OwnerMintDelta | null {
  const nonQuotePos = positive.filter((d) => !MAJOR_QUOTE_MINTS.has(d.mint));
  const nonQuoteNeg = negative.filter((d) => !MAJOR_QUOTE_MINTS.has(d.mint));

  if (nonQuotePos.length === 1) return nonQuotePos[0];
  if (nonQuotePos.length === 0 && nonQuoteNeg.length === 1) return nonQuoteNeg[0];
  if (nonQuotePos.length === 0 && positive.length === 1) return positive[0];
  if (positive.length === 0 && negative.length === 1) return negative[0];
  return null;
}

function toChoice(
  d: OwnerMintDelta,
  signers: Set<string>,
  ownersWithOutgoingSpl: Set<string>,
  ownersWithIncomingSpl: Set<string>
): RecipientChoice {
  const isSigner = signers.has(d.owner);
  const direction: LegDirection = d.deltaRaw > 0n ? 'IN' : 'OUT';
  const hasOutgoing = ownersWithOutgoingSpl.has(d.owner);
  const hasIncoming = ownersWithIncomingSpl.has(d.owner);
  const isMultiLegWallet = hasOutgoing && hasIncoming;

  let roleLabel: string;
  if (d.isNativeSol) {
    roleLabel = direction === 'IN' ? 'Native SOL Recipient' : 'Native SOL Sender';
  } else if (isSigner) {
    roleLabel = direction === 'IN' ? 'Signer · Received' : 'Signer · Sent';
  } else if (isMultiLegWallet) {
    roleLabel = direction === 'IN' ? 'Counterparty / Pool · In' : 'Counterparty / Pool · Out';
  } else {
    roleLabel = direction === 'IN' ? 'Recipient' : 'Sender';
  }

  return {
    recipientWallet: d.owner,
    mint: d.mint,
    decimals: d.decimals,
    netAmountUi: formatTokenAmount(absBigInt(d.deltaRaw), d.decimals),
    balanceDeltaRaw: d.deltaRaw.toString(),
    tokenProgram: d.tokenProgram,
    direction,
    isSigner,
    isNativeSol: d.isNativeSol,
    assetKind: d.assetKind,
    roleLabel,
    hasOutgoingSplDelta: hasOutgoing,
    isWrappedSol: isWrappedSolMint(d.mint),
    selectable: true,
  };
}

function sortChoices(choices: RecipientChoice[]): RecipientChoice[] {
  return [...choices].sort((a, b) => {
    if (a.isSigner !== b.isSigner) return a.isSigner ? -1 : 1;
    const aNonQuote = !MAJOR_QUOTE_MINTS.has(a.mint);
    const bNonQuote = !MAJOR_QUOTE_MINTS.has(b.mint);
    if (aNonQuote !== bNonQuote) return aNonQuote ? -1 : 1;
    if (a.direction !== b.direction) return a.direction === 'IN' ? -1 : 1;
    if (a.isWrappedSol !== b.isWrappedSol) return a.isWrappedSol ? 1 : -1;
    if (a.mint === b.mint) {
      const aAbs = absBigInt(BigInt(a.balanceDeltaRaw));
      const bAbs = absBigInt(BigInt(b.balanceDeltaRaw));
      if (bAbs !== aAbs) return bAbs > aAbs ? 1 : -1;
    } else {
      const mintCmp = a.mint.localeCompare(b.mint);
      if (mintCmp !== 0) return mintCmp;
    }
    return a.recipientWallet.localeCompare(b.recipientWallet);
  });
}

/**
 * Computes attributable native SOL transfer legs when a transaction has no SPL deltas.
 * Excludes tx fees, Jito tips, and account-creation rent deposits.
 */
function computeEligibleNativeSolLegs(ctx: NativeSolContext): OwnerMintDelta[] {
  if (ctx.ixAnalysis.hasParsedInstructions) {
    if (!ctx.ixAnalysis.hasNonTipSystemTransfers) {
      return [];
    }
    const legs: OwnerMintDelta[] = [];
    for (const [owner, net] of ctx.ixAnalysis.systemTransferNet.entries()) {
      if (net === 0n) continue;
      legs.push({
        owner,
        mint: WRAPPED_SOL_MINT,
        decimals: 9,
        tokenProgram: 'Native SOL',
        deltaRaw: net,
        isNativeSol: true,
        assetKind: 'native',
      });
    }
    return legs;
  }

  // Balance-only fallback when instructions are absent
  const legs: OwnerMintDelta[] = [];
  const allAccounts = new Set<string>([
    ...ctx.rawSolDeltas.keys(),
    ...(ctx.feePayer ? [ctx.feePayer] : []),
  ]);
  for (const account of allAccounts) {
    if (JITO_TIP_ACCOUNTS.has(account)) continue;
    const pre = ctx.preBalances.get(account);
    const post = ctx.postBalances.get(account);
    // Skip empty newly created ATA rent deposits
    if (pre === 0n && post === ATA_RENT_LAMPORTS) continue;
    const delta = reconciledSolTradeDelta(account, ctx);
    if (delta === null || delta === 0n) continue;
    legs.push({
      owner: account,
      mint: WRAPPED_SOL_MINT,
      decimals: 9,
      tokenProgram: 'Native SOL',
      deltaRaw: delta,
      isNativeSol: true,
      assetKind: 'native',
    });
  }
  return legs;
}

export function decodeReceiptFromTransaction(
  tx: RpcParsedTransaction | null,
  signature: string,
  recipientWallet?: string,
  targetMint?: string,
  targetAssetKind?: AssetKind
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
        isNativeSol: false,
        assetKind: 'spl',
      });
    }
  }

  const allNonZero = [...byOwnerMint.values()].filter((d) => d.deltaRaw !== 0n);
  const { allKeys, signers, feePayer } = extractAccountKeys(tx);
  const ixAnalysis = analyzeInstructions(tx);
  const solCtx = buildNativeSolContext(tx, allKeys, feePayer, ixAnalysis);

  const ownersWithOutgoingSpl = new Set(
    allNonZero.filter((d) => d.deltaRaw < 0n).map((d) => d.owner)
  );
  const ownersWithIncomingSpl = new Set(
    allNonZero.filter((d) => d.deltaRaw > 0n).map((d) => d.owner)
  );
  const ownersWithBothInAndOut = new Set(
    [...ownersWithIncomingSpl].filter((o) => ownersWithOutgoingSpl.has(o))
  );

  const normalizedRecipient = recipientWallet?.trim() || undefined;
  const normalizedMint = targetMint?.trim() || undefined;

  // --- CASE A: No SPL / Token-2022 deltas — attributable Native SOL transfers only ---
  if (allNonZero.length === 0) {
    if (normalizedMint && normalizedMint !== WRAPPED_SOL_MINT) {
      throw new EvaluationError(
        'UNSUPPORTED_SHAPE',
        `No balance delta found for mint ${normalizedMint} in this transaction.`,
        422
      );
    }
    if (targetAssetKind === 'spl') {
      throw new EvaluationError(
        'UNSUPPORTED_SHAPE',
        'No SPL or Token-2022 balance delta found in this transaction.',
        422
      );
    }

    const eligibleNativeLegs = computeEligibleNativeSolLegs(solCtx);
    const positiveNative = eligibleNativeLegs.filter((d) => d.deltaRaw > 0n);

    if (normalizedRecipient) {
      const matched = eligibleNativeLegs.find((d) => d.owner === normalizedRecipient);
      if (!matched) {
        throw new EvaluationError(
          'UNSUPPORTED_SHAPE',
          `Wallet ${normalizedRecipient} had no attributable SPL token or native SOL transfer delta in this transaction.`,
          422
        );
      }
      return buildDecodedResult(txSummary, matched, false, allNonZero, solCtx);
    }

    if (positiveNative.length === 0) {
      throw new EvaluationError(
        'UNSUPPORTED_SHAPE',
        'No SPL token or attributable native SOL transfer found in this transaction (for example, a memo, vote, account creation, or fee-only instruction).',
        422
      );
    }

    if (positiveNative.length === 1) {
      return buildDecodedResult(txSummary, positiveNative[0], true, allNonZero, solCtx);
    }

    const choices = sortChoices(
      positiveNative.map((d) => toChoice(d, signers, ownersWithOutgoingSpl, ownersWithIncomingSpl))
    );
    return {
      kind: 'RECIPIENT_SELECTION_REQUIRED',
      tx: txSummary,
      recipientChoices: choices,
      message: `Detected ${choices.length} native SOL credits in this transaction. Select a recipient to value.`,
    };
  }

  // --- CASE B: Explicit recipientWallet supplied ---
  if (normalizedRecipient) {
    const walletSplDeltas = allNonZero.filter((d) => d.owner === normalizedRecipient);
    const walletTradeSol = reconciledSolTradeDelta(normalizedRecipient, solCtx);
    const hasAttributableNativeSol =
      walletTradeSol !== null && walletTradeSol !== 0n && !isCreatedOrTipAccount(normalizedRecipient, solCtx);

    const buildWalletNativeLeg = (): OwnerMintDelta => ({
      owner: normalizedRecipient,
      mint: WRAPPED_SOL_MINT,
      decimals: 9,
      tokenProgram: 'Native SOL',
      deltaRaw: walletTradeSol!,
      isNativeSol: true,
      assetKind: 'native',
    });

    // Explicit native SOL request
    if (targetAssetKind === 'native') {
      if (normalizedMint && normalizedMint !== WRAPPED_SOL_MINT) {
        throw new EvaluationError(
          'UNSUPPORTED_SHAPE',
          `Native SOL legs use mint ${WRAPPED_SOL_MINT}; mint ${normalizedMint} is incompatible with assetKind=native.`,
          422
        );
      }
      if (!hasAttributableNativeSol) {
        throw new EvaluationError(
          'UNSUPPORTED_SHAPE',
          `Wallet ${normalizedRecipient} had no attributable native SOL transfer delta beyond fees/rent in this transaction.`,
          422
        );
      }
      return buildDecodedResult(txSummary, buildWalletNativeLeg(), false, allNonZero, solCtx);
    }

    if (normalizedMint) {
      const exactSpl = walletSplDeltas.find((d) => d.mint === normalizedMint);
      if (exactSpl) {
        return buildDecodedResult(txSummary, exactSpl, false, allNonZero, solCtx);
      }
      // Allow resolving WRAPPED_SOL_MINT to reconciled native SOL only when assetKind !== 'spl' and attributable SOL changed
      if (
        targetAssetKind !== 'spl' &&
        normalizedMint === WRAPPED_SOL_MINT &&
        hasAttributableNativeSol
      ) {
        return buildDecodedResult(txSummary, buildWalletNativeLeg(), false, allNonZero, solCtx);
      }
      throw new EvaluationError(
        'UNSUPPORTED_SHAPE',
        `Wallet ${normalizedRecipient} had no balance delta for mint ${normalizedMint} in this transaction.`,
        422
      );
    }

    if (walletSplDeltas.length === 0) {
      if (targetAssetKind !== 'spl' && hasAttributableNativeSol) {
        return buildDecodedResult(txSummary, buildWalletNativeLeg(), false, allNonZero, solCtx);
      }
      throw new EvaluationError(
        'UNSUPPORTED_SHAPE',
        `Wallet ${normalizedRecipient} had no SPL, Token-2022, or attributable native SOL balance delta in this transaction.`,
        422
      );
    }

    if (walletSplDeltas.length === 1) {
      return buildDecodedResult(txSummary, walletSplDeltas[0], false, allNonZero, solCtx);
    }

    const walletPos = walletSplDeltas.filter((d) => d.deltaRaw > 0n);
    const walletNeg = walletSplDeltas.filter((d) => d.deltaRaw < 0n);

    if (walletPos.length > 0 && walletNeg.length > 0) {
      const primary = pickPrimarySwapLeg(walletPos, walletNeg);
      if (primary) {
        return buildDecodedResult(txSummary, primary, false, allNonZero, solCtx);
      }
    }

    const choices = sortChoices(
      walletSplDeltas.map((d) => toChoice(d, signers, ownersWithOutgoingSpl, ownersWithIncomingSpl))
    );
    return {
      kind: 'RECIPIENT_SELECTION_REQUIRED',
      tx: txSummary,
      recipientChoices: choices,
      message: `Wallet ${normalizedRecipient.slice(0, 6)}…${normalizedRecipient.slice(-4)} had ${choices.length} token balance changes in this transaction. Select which token leg to value.`,
    };
  }

  // --- CASE C: Auto-detection when recipientWallet is omitted ---

  // Strict mint constraint when mint is provided without recipientWallet
  if (normalizedMint) {
    const mintMatchingSpl =
      targetAssetKind === 'native' ? [] : allNonZero.filter((d) => d.mint === normalizedMint);

    // If explicitly asking for WRAPPED_SOL_MINT (or assetKind === 'native') and no SPL leg matched,
    // check attributable native SOL deltas on signers/counterparties.
    let mintMatching: OwnerMintDelta[] = [...mintMatchingSpl];
    if (
      mintMatching.length === 0 &&
      targetAssetKind !== 'spl' &&
      normalizedMint === WRAPPED_SOL_MINT
    ) {
      for (const account of new Set<string>([...solCtx.rawSolDeltas.keys()])) {
        if (isCreatedOrTipAccount(account, solCtx)) continue;
        const tradeSol = reconciledSolTradeDelta(account, solCtx);
        if (tradeSol !== null && tradeSol !== 0n) {
          mintMatching.push({
            owner: account,
            mint: WRAPPED_SOL_MINT,
            decimals: 9,
            tokenProgram: 'Native SOL',
            deltaRaw: tradeSol,
            isNativeSol: true,
            assetKind: 'native',
          });
        }
      }
    }

    if (mintMatching.length === 0) {
      throw new EvaluationError(
        'UNSUPPORTED_SHAPE',
        `No balance delta found for mint ${normalizedMint} in this transaction.`,
        422
      );
    }

    if (mintMatching.length === 1) {
      return buildDecodedResult(txSummary, mintMatching[0], true, allNonZero, solCtx);
    }

    // Prefer a single matching signer leg when unambiguous
    const signerMatches = mintMatching.filter((d) => signers.has(d.owner));
    if (signerMatches.length === 1) {
      return buildDecodedResult(txSummary, signerMatches[0], true, allNonZero, solCtx);
    }

    // Prefer a single clean positive recipient only if no exchange activity is present
    const cleanPosMatches = mintMatching.filter(
      (d) => d.deltaRaw > 0n && !ownersWithOutgoingSpl.has(d.owner)
    );
    if (ownersWithBothInAndOut.size === 0 && cleanPosMatches.length === 1) {
      return buildDecodedResult(txSummary, cleanPosMatches[0], true, allNonZero, solCtx);
    }

    const choices = sortChoices(
      mintMatching.map((d) => toChoice(d, signers, ownersWithOutgoingSpl, ownersWithIncomingSpl))
    );
    return {
      kind: 'RECIPIENT_SELECTION_REQUIRED',
      tx: txSummary,
      recipientChoices: choices,
      message: `Detected ${choices.length} wallet legs for mint ${normalizedMint.slice(0, 6)}…${normalizedMint.slice(-4)}. Select which wallet leg to value.`,
    };
  }

  const allPositive = allNonZero.filter((d) => d.deltaRaw > 0n);

  // 1. Check for a Signer-initiated Swap, Exchange, or Wrap
  const signerSwapCandidates: Array<{
    owner: string;
    pos: OwnerMintDelta[];
    neg: OwnerMintDelta[];
  }> = [];

  for (const signer of signers) {
    const sDeltas = allNonZero.filter((d) => d.owner === signer);
    if (sDeltas.length === 0) continue;
    const sPos = sDeltas.filter((d) => d.deltaRaw > 0n);
    const sNeg = sDeltas.filter((d) => d.deltaRaw < 0n);
    const sTradeSol = reconciledSolTradeDelta(signer, solCtx);

    const isSplToSpl = sPos.length > 0 && sNeg.length > 0;
    const isSolWrap =
      sPos.length === 1 &&
      sNeg.length === 0 &&
      isWrappedSolMint(sPos[0].mint) &&
      getSameMintSenders(sPos[0].mint, signer, allNonZero).length === 0 &&
      sTradeSol !== null &&
      sTradeSol < -MIN_TIED_SOL_TRADE_LAMPORTS;
    const isSolUnwrap =
      sNeg.length === 1 &&
      sPos.length === 0 &&
      isWrappedSolMint(sNeg[0].mint) &&
      getSameMintReceivers(sNeg[0].mint, signer, allNonZero).length === 0 &&
      sTradeSol !== null &&
      sTradeSol > MIN_TIED_SOL_TRADE_LAMPORTS;
    const isSolBuy =
      sPos.length > 0 &&
      sNeg.length === 0 &&
      !isSolWrap &&
      sTradeSol !== null &&
      sTradeSol < -MIN_TIED_SOL_TRADE_LAMPORTS &&
      sPos.some(
        (d) =>
          hasCounterpartySolBuySettlement(signer, d.mint, allNonZero, solCtx) ||
          hasMintedSolExchangeSettlement(signer, d.mint, allNonZero, solCtx)
      );
    const isSolSell =
      sNeg.length > 0 &&
      sPos.length === 0 &&
      !isSolUnwrap &&
      sTradeSol !== null &&
      sTradeSol > MIN_TIED_SOL_TRADE_LAMPORTS &&
      sNeg.some(
        (d) =>
          hasCounterpartySolSellSettlement(signer, d.mint, allNonZero, solCtx) ||
          hasBurnedSolExchangeSettlement(signer, d.mint, allNonZero, solCtx)
      );

    if (isSplToSpl || isSolWrap || isSolUnwrap || isSolBuy || isSolSell) {
      signerSwapCandidates.push({ owner: signer, pos: sPos, neg: sNeg });
    }
  }

  if (signerSwapCandidates.length === 1) {
    const trader = signerSwapCandidates[0];
    const traderDeltas = [...trader.pos, ...trader.neg];
    const primary = pickPrimarySwapLeg(trader.pos, trader.neg);
    if (primary) {
      return buildDecodedResult(txSummary, primary, true, allNonZero, solCtx);
    }
    const choices = sortChoices(
      traderDeltas.map((d) => toChoice(d, signers, ownersWithOutgoingSpl, ownersWithIncomingSpl))
    );
    return {
      kind: 'RECIPIENT_SELECTION_REQUIRED',
      tx: txSummary,
      recipientChoices: choices,
      message: `Detected multiple token legs for signer ${trader.owner.slice(0, 6)}…${trader.owner.slice(-4)}. Select which token leg to value.`,
    };
  }

  // Guard: If exchange/swap activity exists (e.g., PDA-delegated swap with a referral fee wallet,
  // or a 2-signer OTC swap), NEVER silently fall back to auto-selecting a stray referral fee credit!
  const hasAnyExchangeActivity =
    ownersWithBothInAndOut.size > 0 || signerSwapCandidates.length > 1;

  if (!hasAnyExchangeActivity) {
    // 2. Clean one-way SPL / Token-2022 receipts (airdrops, payouts, transfers, claims)
    const cleanPositive = allPositive.filter((d) => !ownersWithOutgoingSpl.has(d.owner));

    if (cleanPositive.length === 1) {
      return buildDecodedResult(txSummary, cleanPositive[0], true, allNonZero, solCtx);
    }

    if (cleanPositive.length > 1) {
      const choices = sortChoices(
        cleanPositive.map((d) =>
          toChoice(d, signers, ownersWithOutgoingSpl, ownersWithIncomingSpl)
        )
      );
      return {
        kind: 'RECIPIENT_SELECTION_REQUIRED',
        tx: txSummary,
        recipientChoices: choices,
        message: `Detected ${choices.length} positive SPL balance credits in this transaction. Select a token leg to value.`,
      };
    }

    // 3. Outgoing-only SPL transactions (burns or deposits with no SPL credit)
    if (allPositive.length === 0) {
      if (allNonZero.length === 1) {
        return buildDecodedResult(txSummary, allNonZero[0], true, allNonZero, solCtx);
      }
      const choices = sortChoices(
        allNonZero.map((d) => toChoice(d, signers, ownersWithOutgoingSpl, ownersWithIncomingSpl))
      );
      return {
        kind: 'RECIPIENT_SELECTION_REQUIRED',
        tx: txSummary,
        recipientChoices: choices,
        message: `Detected ${choices.length} outgoing SPL token balance changes in this transaction. Select which token leg to value.`,
      };
    }
  }

  // 4. Fallback for delegated/PDA swaps, multi-signer swaps, or complex multi-party trades:
  // If a single owner holds all SPL deltas and has an unambiguous primary leg, auto-select it;
  // otherwise surface every token leg as selectable (never auto-picking a referral fee wallet).
  const distinctOwners = new Set(allNonZero.map((d) => d.owner));
  if (distinctOwners.size === 1) {
    const pos = allNonZero.filter((d) => d.deltaRaw > 0n);
    const neg = allNonZero.filter((d) => d.deltaRaw < 0n);
    const primary = pickPrimarySwapLeg(pos, neg);
    if (primary) {
      return buildDecodedResult(txSummary, primary, true, allNonZero, solCtx);
    }
  }

  const allChoices = sortChoices(
    allNonZero.map((d) => toChoice(d, signers, ownersWithOutgoingSpl, ownersWithIncomingSpl))
  );
  return {
    kind: 'RECIPIENT_SELECTION_REQUIRED',
    tx: txSummary,
    recipientChoices: allChoices,
    message: `Detected ${allChoices.length} token balance legs across this transaction. Select which wallet and token leg to value.`,
  };
}
