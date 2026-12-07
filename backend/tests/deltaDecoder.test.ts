import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeReceiptFromTransaction,
  formatTokenAmount,
  SPL_TOKEN_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  USDC_MINT,
  WRAPPED_SOL_MINT,
} from '../src/deltaDecoder.js';
import { RpcParsedTransaction } from '../src/solanaRpc.js';
import { EvaluationError } from '../src/types.js';

const MINT_A = 'ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82';
const MINT_B = 'oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp';
const SENDER = 'Sender1111111111111111111111111111111111111';
const RECIPIENT = 'Recip11111111111111111111111111111111111111';
const RECIPIENT_2 = 'Recip22222222222222222222222222222222222222';
const POOL_PDA = 'HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC';
const SIG = '4P5v8fwFmXm9Jua7Hg37AmqvgPYDsFQ75YmkogY9u3kRC4NmoQfJXW8ASqyMoWXm7mCXNx27mjue1qgdFsdwuFY';

test('formatTokenAmount handles large BigInt decimals cleanly without IEEE-754 drift', () => {
  assert.equal(formatTokenAmount(123450000n, 6), '123.45');
  assert.equal(formatTokenAmount(1000000n, 6), '1');
  assert.equal(formatTokenAmount(1n, 9), '0.000000001');
  assert.equal(formatTokenAmount(0n, 6), '0');
});

test('auto-selects sole positive SPL recipient when recipientWallet is omitted', () => {
  const tx: RpcParsedTransaction = {
    slot: 415560634,
    blockTime: 1777118400,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: SENDER, signer: true },
          { pubkey: RECIPIENT, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      preTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '500000000', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '250000000', decimals: 6 },
        },
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '250000000', decimals: 6 },
        },
      ],
    },
  };

  const result = decodeReceiptFromTransaction(tx, SIG);
  assert.equal(result.kind, 'DECODED');
  if (result.kind === 'DECODED') {
    assert.equal(result.receipt.recipientWallet, RECIPIENT);
    assert.equal(result.receipt.netAmountUi, '250');
    assert.equal(result.receipt.balanceDeltaRaw, '250000000');
    assert.equal(result.receipt.tokenProgram, 'SPL Token');
    assert.equal(result.receipt.eventType, 'RECEIPT');
    assert.equal(result.receipt.direction, 'IN');
    assert.equal(result.receipt.autoSelectedRecipient, true);
  }
});

test('does not misclassify transfer + closeAccount ATA rent reclaim as a SOL sell swap', () => {
  const tx: RpcParsedTransaction = {
    slot: 415560635,
    blockTime: 1777118401,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: SENDER, signer: true },
          { pubkey: RECIPIENT, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      // Sender reclaims 0.00203928 SOL ATA rent; recipient does not lose SOL or send SPL
      preBalances: [1_000_000_000, 1_000_000_000],
      postBalances: [1_002_034_280, 1_000_000_000],
      preTokenBalances: [
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 3,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
      ],
    },
  };

  const result = decodeReceiptFromTransaction(tx, SIG);
  assert.equal(result.kind, 'DECODED');
  if (result.kind === 'DECODED') {
    assert.equal(result.receipt.recipientWallet, RECIPIENT);
    assert.equal(result.receipt.eventType, 'RECEIPT');
    assert.equal(result.receipt.direction, 'IN');
  }
});

test('accurately computes net Token-2022 credited balance after transfer fee', () => {
  const tx: RpcParsedTransaction = {
    slot: 420000000,
    blockTime: 1780000000,
    meta: {
      err: null,
      preTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_A,
          owner: SENDER,
          programId: TOKEN_2022_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_A,
          owner: SENDER,
          programId: TOKEN_2022_PROGRAM_ID,
          uiTokenAmount: { amount: '0', decimals: 6 },
        },
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: TOKEN_2022_PROGRAM_ID,
          uiTokenAmount: { amount: '97500000', decimals: 6 },
        },
      ],
    },
  };

  const result = decodeReceiptFromTransaction(tx, SIG, RECIPIENT);
  assert.equal(result.kind, 'DECODED');
  if (result.kind === 'DECODED') {
    assert.equal(result.receipt.netAmountUi, '97.5');
    assert.equal(result.receipt.tokenProgram, 'Token-2022');
    assert.equal(result.receipt.eventType, 'RECEIPT');
    assert.equal(result.receipt.autoSelectedRecipient, false);
  }
});

test('returns RECIPIENT_SELECTION_REQUIRED for multi-recipient airdrop when recipientWallet omitted', () => {
  const tx: RpcParsedTransaction = {
    slot: 420000000,
    blockTime: 1780000000,
    meta: {
      err: null,
      preTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '300000000', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '0', decimals: 6 },
        },
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
        {
          accountIndex: 3,
          mint: MINT_A,
          owner: RECIPIENT_2,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '200000000', decimals: 6 },
        },
      ],
    },
  };

  const result = decodeReceiptFromTransaction(tx, SIG);
  assert.equal(result.kind, 'RECIPIENT_SELECTION_REQUIRED');
  if (result.kind === 'RECIPIENT_SELECTION_REQUIRED') {
    assert.equal(result.recipientChoices.length, 2);
    assert.ok(result.recipientChoices.every((c) => c.selectable));
  }

  const explicit = decodeReceiptFromTransaction(tx, SIG, RECIPIENT_2);
  assert.equal(explicit.kind, 'DECODED');
  if (explicit.kind === 'DECODED') {
    assert.equal(explicit.receipt.netAmountUi, '200');
  }
});

test('auto-selects signer acquired token leg for Jupiter SPL-to-SPL swap and supports switching legs via mint', () => {
  // Mirrors live Jupiter tx 4VE9TaKrz...NEh (0.1 USDC -> 0.00157754991 ORE)
  const tx: RpcParsedTransaction = {
    slot: 477873176,
    blockTime: 1796494249,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: RECIPIENT, signer: true },
          { pubkey: POOL_PDA, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 10591,
      preTokenBalances: [
        {
          accountIndex: 2,
          mint: USDC_MINT,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000', decimals: 6 },
        },
        {
          accountIndex: 3,
          mint: MINT_B,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '157754991', decimals: 11 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 2,
          mint: USDC_MINT,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '0', decimals: 6 },
        },
        {
          accountIndex: 3,
          mint: MINT_B,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '0', decimals: 11 },
        },
        {
          accountIndex: 4,
          mint: USDC_MINT,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000', decimals: 6 },
        },
        {
          accountIndex: 5,
          mint: MINT_B,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '157754991', decimals: 11 },
        },
      ],
    },
  };

  // Auto-selected: signer's acquired non-quote token (MINT_B)
  const result = decodeReceiptFromTransaction(tx, SIG);
  assert.equal(result.kind, 'DECODED');
  if (result.kind === 'DECODED') {
    assert.equal(result.receipt.recipientWallet, RECIPIENT);
    assert.equal(result.receipt.mint, MINT_B);
    assert.equal(result.receipt.netAmountUi, '0.00157754991');
    assert.equal(result.receipt.eventType, 'SWAP');
    assert.equal(result.receipt.direction, 'IN');
    assert.equal(result.receipt.counterpartySummary, 'Sent 0.1 USDC');
    assert.equal(result.receipt.otherLegs.length, 1);
    assert.equal(result.receipt.otherLegs[0].mint, USDC_MINT);
    assert.equal(result.receipt.otherLegs[0].direction, 'OUT');
  }

  // Switch leg explicitly to the spent USDC leg
  const usdcLeg = decodeReceiptFromTransaction(tx, SIG, RECIPIENT, USDC_MINT);
  assert.equal(usdcLeg.kind, 'DECODED');
  if (usdcLeg.kind === 'DECODED') {
    assert.equal(usdcLeg.receipt.mint, USDC_MINT);
    assert.equal(usdcLeg.receipt.netAmountUi, '0.1');
    assert.equal(usdcLeg.receipt.balanceDeltaRaw, '-100000');
    assert.equal(usdcLeg.receipt.direction, 'OUT');
    assert.equal(usdcLeg.receipt.eventType, 'SWAP');
  }
});

test('decodes SOL-funded buy, Meteora-style SOL-settled sell (ignoring pool PDA), and WSOL wrap', () => {
  // 1. SOL-funded buy: signer spends 2 SOL, receives 400 MINT_A
  const solBuyTx: RpcParsedTransaction = {
    slot: 420000001,
    blockTime: 1780000000,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: RECIPIENT, signer: true },
          { pubkey: POOL_PDA, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [5_000_000_000, 10_000_000_000],
      postBalances: [2_999_995_000, 12_000_000_000],
      preTokenBalances: [
        {
          accountIndex: 3,
          mint: MINT_A,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '500000000', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 3,
          mint: MINT_A,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
        {
          accountIndex: 4,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '400000000', decimals: 6 },
        },
      ],
    },
  };
  const buyRes = decodeReceiptFromTransaction(solBuyTx, SIG);
  assert.equal(buyRes.kind, 'DECODED');
  if (buyRes.kind === 'DECODED') {
    assert.equal(buyRes.receipt.recipientWallet, RECIPIENT);
    assert.equal(buyRes.receipt.mint, MINT_A);
    assert.equal(buyRes.receipt.netAmountUi, '400');
    assert.equal(buyRes.receipt.eventType, 'SWAP');
    assert.equal(buyRes.receipt.direction, 'IN');
    assert.equal(buyRes.receipt.counterpartySummary, 'Sent ~2 SOL');
    assert.ok(buyRes.receipt.otherLegs.some((l) => l.isNativeSol && l.direction === 'OUT' && l.amountUi === '2'));
  }

  // 2. Meteora DAMM v2 style Token -> Native SOL sell:
  // Signer sends 400 MINT_A and receives native SOL; pool PDA receives 400 MINT_A and sends WSOL
  const solSellTx: RpcParsedTransaction = {
    slot: 420000002,
    blockTime: 1780000000,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: SENDER, signer: true },
          { pubkey: POOL_PDA, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [1_000_000_000, 10_000_000_000],
      postBalances: [1_500_000_000, 10_000_000_000],
      preTokenBalances: [
        {
          accountIndex: 3,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '400000000', decimals: 6 },
        },
        {
          accountIndex: 5,
          mint: WRAPPED_SOL_MINT,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '2000000000', decimals: 9 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 3,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '0', decimals: 6 },
        },
        {
          accountIndex: 4,
          mint: MINT_A,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '400000000', decimals: 6 },
        },
        {
          accountIndex: 5,
          mint: WRAPPED_SOL_MINT,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '1500000000', decimals: 9 },
        },
      ],
    },
  };
  const sellRes = decodeReceiptFromTransaction(solSellTx, SIG);
  assert.equal(sellRes.kind, 'DECODED');
  if (sellRes.kind === 'DECODED') {
    assert.equal(sellRes.receipt.recipientWallet, SENDER);
    assert.equal(sellRes.receipt.mint, MINT_A);
    assert.equal(sellRes.receipt.netAmountUi, '400');
    assert.equal(sellRes.receipt.balanceDeltaRaw, '-400000000');
    assert.equal(sellRes.receipt.eventType, 'SWAP');
    assert.equal(sellRes.receipt.direction, 'OUT');
    assert.equal(sellRes.receipt.counterpartySummary, 'Received ~0.500005 SOL');
  }

  // 3. Self-wrap: SOL -> WSOL
  const wsolWrapTx: RpcParsedTransaction = {
    slot: 420000003,
    blockTime: 1780000000,
    transaction: { message: { accountKeys: [{ pubkey: RECIPIENT, signer: true }] } },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [2_000_000_000],
      postBalances: [997_000_000],
      preTokenBalances: [],
      postTokenBalances: [
        {
          accountIndex: 2,
          mint: WRAPPED_SOL_MINT,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '1000000000', decimals: 9 },
        },
      ],
    },
  };
  const wrapRes = decodeReceiptFromTransaction(wsolWrapTx, SIG);
  assert.equal(wrapRes.kind, 'DECODED');
  if (wrapRes.kind === 'DECODED') {
    assert.equal(wrapRes.receipt.mint, WRAPPED_SOL_MINT);
    assert.equal(wrapRes.receipt.netAmountUi, '1');
    assert.equal(wrapRes.receipt.eventType, 'WRAP');
    assert.equal(wrapRes.receipt.direction, 'IN');
  }
});

test('decodes native SOL-only transfer via WRAPPED_SOL_MINT', () => {
  const tx: RpcParsedTransaction = {
    slot: 420000010,
    blockTime: 1780000000,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: SENDER, signer: true },
          { pubkey: RECIPIENT, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [5_000_000_000, 1_000_000_000],
      postBalances: [3_499_995_000, 2_500_000_000],
      preTokenBalances: [],
      postTokenBalances: [],
    },
  };

  const res = decodeReceiptFromTransaction(tx, SIG);
  assert.equal(res.kind, 'DECODED');
  if (res.kind === 'DECODED') {
    assert.equal(res.receipt.recipientWallet, RECIPIENT);
    assert.equal(res.receipt.mint, WRAPPED_SOL_MINT);
    assert.equal(res.receipt.netAmountUi, '1.5');
    assert.equal(res.receipt.tokenProgram, 'Native SOL');
    assert.equal(res.receipt.eventType, 'NATIVE_SOL_TRANSFER');
    assert.equal(res.receipt.direction, 'IN');
  }
});

test('prompts selectable token legs for multi-token claim on a single wallet', () => {
  const tx: RpcParsedTransaction = {
    slot: 420000020,
    blockTime: 1780000000,
    meta: {
      err: null,
      preTokenBalances: [],
      postTokenBalances: [
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
        {
          accountIndex: 3,
          mint: MINT_B,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '50000000', decimals: 6 },
        },
      ],
    },
  };

  const prompt = decodeReceiptFromTransaction(tx, SIG, RECIPIENT);
  assert.equal(prompt.kind, 'RECIPIENT_SELECTION_REQUIRED');
  if (prompt.kind === 'RECIPIENT_SELECTION_REQUIRED') {
    assert.equal(prompt.recipientChoices.length, 2);
    assert.ok(prompt.recipientChoices.every((c) => c.selectable));
  }

  const chosen = decodeReceiptFromTransaction(tx, SIG, RECIPIENT, MINT_B);
  assert.equal(chosen.kind, 'DECODED');
  if (chosen.kind === 'DECODED') {
    assert.equal(chosen.receipt.mint, MINT_B);
    assert.equal(chosen.receipt.netAmountUi, '50');
  }
});

test('rejects missing preTokenBalances snapshot as UNSUPPORTED_SHAPE', () => {
  const tx: RpcParsedTransaction = {
    slot: 420000000,
    blockTime: 1780000000,
    meta: {
      err: null,
      postTokenBalances: [
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
      ],
    },
  };

  assert.throws(
    () => decodeReceiptFromTransaction(tx, SIG, RECIPIENT),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNSUPPORTED_SHAPE'
  );
});

test('airdrop claim with Jito tip and ATA creation rent stays RECEIPT (not SWAP)', () => {
  const jitoTip = '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5';
  const newAta = 'NewAta1111111111111111111111111111111111111';
  const tx: RpcParsedTransaction = {
    slot: 420000100,
    blockTime: 1780000100,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: RECIPIENT, signer: true },
          { pubkey: SENDER, signer: false },
          { pubkey: jitoTip, signer: false },
          { pubkey: newAta, signer: false },
        ],
        instructions: [
          {
            program: 'system',
            programId: SYSTEM_PROGRAM_ID,
            parsed: { type: 'transfer', info: { source: RECIPIENT, destination: jitoTip, lamports: 10_000_000 } },
          },
          {
            program: 'system',
            programId: SYSTEM_PROGRAM_ID,
            parsed: { type: 'createAccount', info: { source: RECIPIENT, newAccount: newAta, lamports: 2_039_280 } },
          },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [50_000_000, 100_000_000, 1_000_000, 0],
      postBalances: [37_955_720, 100_000_000, 11_000_000, 2_039_280],
      preTokenBalances: [
        {
          accountIndex: 4,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '500000000', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 4,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '400000000', decimals: 6 },
        },
        {
          accountIndex: 3,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
      ],
    },
  };

  const res = decodeReceiptFromTransaction(tx, SIG);
  assert.equal(res.kind, 'DECODED');
  if (res.kind === 'DECODED') {
    assert.equal(res.receipt.eventType, 'RECEIPT');
    assert.equal(res.receipt.direction, 'IN');
    assert.equal(res.receipt.counterpartySummary, null);
    assert.equal(res.receipt.otherLegs.length, 0);
  }
});

test('sub-0.005 SOL Pump.fun micro-buy decodes as SWAP with exact reconciled principal', () => {
  const newAta = 'NewAta2222222222222222222222222222222222222';
  const tx: RpcParsedTransaction = {
    slot: 420000101,
    blockTime: 1780000101,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: RECIPIENT, signer: true },
          { pubkey: POOL_PDA, signer: false },
          { pubkey: newAta, signer: false },
        ],
        instructions: [
          {
            program: 'system',
            programId: SYSTEM_PROGRAM_ID,
            parsed: { type: 'createAccount', info: { source: RECIPIENT, newAccount: newAta, lamports: 2_039_280 } },
          },
          {
            program: 'system',
            programId: SYSTEM_PROGRAM_ID,
            parsed: { type: 'transfer', info: { source: RECIPIENT, destination: POOL_PDA, lamports: 3_000_000 } },
          },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [50_000_000, 100_000_000, 0],
      postBalances: [44_955_720, 103_000_000, 2_039_280],
      preTokenBalances: [
        {
          accountIndex: 3,
          mint: MINT_A,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '900000000', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 3,
          mint: MINT_A,
          owner: POOL_PDA,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '800000000', decimals: 6 },
        },
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
      ],
    },
  };

  const res = decodeReceiptFromTransaction(tx, SIG);
  assert.equal(res.kind, 'DECODED');
  if (res.kind === 'DECODED') {
    assert.equal(res.receipt.eventType, 'SWAP');
    assert.equal(res.receipt.direction, 'IN');
    assert.equal(res.receipt.counterpartySummary, 'Sent 0.003 SOL');
    assert.equal(res.receipt.otherLegs[0].amountUi, '0.003');
  }
});

test('SOL to minted LST and LST burn to SOL both decode as EXCHANGE with native SOL leg', () => {
  const stakePool = 'StakePool1111111111111111111111111111111111';
  const stakeTx: RpcParsedTransaction = {
    slot: 420000102,
    blockTime: 1780000102,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: RECIPIENT, signer: true },
          { pubkey: stakePool, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [20_000_000_000, 500_000_000_000],
      postBalances: [9_999_995_000, 510_000_000_000],
      preTokenBalances: [],
      postTokenBalances: [
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '8900000000', decimals: 9 },
        },
      ],
    },
  };
  const stakeRes = decodeReceiptFromTransaction(stakeTx, SIG);
  assert.equal(stakeRes.kind, 'DECODED');
  if (stakeRes.kind === 'DECODED') {
    assert.equal(stakeRes.receipt.eventType, 'EXCHANGE');
    assert.equal(stakeRes.receipt.direction, 'IN');
    assert.ok(stakeRes.receipt.otherLegs.some((l) => l.isNativeSol && l.amountUi === '10'));
  }

  const unstakeTx: RpcParsedTransaction = {
    slot: 420000103,
    blockTime: 1780000103,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: RECIPIENT, signer: true },
          { pubkey: stakePool, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [1_000_000_000, 510_000_000_000],
      postBalances: [10_999_995_000, 500_000_000_000],
      preTokenBalances: [
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '8900000000', decimals: 9 },
        },
      ],
      postTokenBalances: [],
    },
  };
  const unstakeRes = decodeReceiptFromTransaction(unstakeTx, SIG);
  assert.equal(unstakeRes.kind, 'DECODED');
  if (unstakeRes.kind === 'DECODED') {
    assert.equal(unstakeRes.receipt.eventType, 'EXCHANGE');
    assert.equal(unstakeRes.receipt.direction, 'OUT');
    assert.ok(unstakeRes.receipt.otherLegs.some((l) => l.isNativeSol && l.amountUi === '10'));
  }
});

test('strictly enforces mint filter (returns 422 when mint absent, with or without recipientWallet)', () => {
  const nativeTx: RpcParsedTransaction = {
    slot: 420000104,
    blockTime: 1780000104,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: SENDER, signer: true },
          { pubkey: RECIPIENT, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [5_000_000_000, 1_000_000_000],
      postBalances: [3_999_995_000, 2_000_000_000],
      preTokenBalances: [],
      postTokenBalances: [],
    },
  };

  assert.throws(
    () => decodeReceiptFromTransaction(nativeTx, SIG, undefined, USDC_MINT),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNSUPPORTED_SHAPE'
  );
  assert.throws(
    () => decodeReceiptFromTransaction(nativeTx, SIG, RECIPIENT, USDC_MINT),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNSUPPORTED_SHAPE'
  );
});

test('delegated PDA swap with referral fee never auto-selects the referral fee wallet', () => {
  const relayer = 'Relayer111111111111111111111111111111111111';
  const pdaTrader = 'PdaTrader1111111111111111111111111111111111';
  const feeWallet = 'FeeWallet1111111111111111111111111111111111';
  const tx: RpcParsedTransaction = {
    slot: 420000105,
    blockTime: 1780000105,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: relayer, signer: true },
          { pubkey: pdaTrader, signer: false },
          { pubkey: POOL_PDA, signer: false },
          { pubkey: feeWallet, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [1_000_000_000, 0, 0, 0],
      postBalances: [999_995_000, 0, 0, 0],
      preTokenBalances: [
        { accountIndex: 4, mint: USDC_MINT, owner: pdaTrader, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '100000000', decimals: 6 } },
        { accountIndex: 5, mint: MINT_A, owner: POOL_PDA, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '100000000', decimals: 6 } },
      ],
      postTokenBalances: [
        { accountIndex: 4, mint: USDC_MINT, owner: pdaTrader, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '0', decimals: 6 } },
        { accountIndex: 5, mint: MINT_A, owner: POOL_PDA, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '0', decimals: 6 } },
        { accountIndex: 6, mint: USDC_MINT, owner: POOL_PDA, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '100000000', decimals: 6 } },
        { accountIndex: 7, mint: MINT_A, owner: pdaTrader, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '99000000', decimals: 6 } },
        { accountIndex: 8, mint: MINT_A, owner: feeWallet, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '1000000', decimals: 6 } },
      ],
    },
  };

  const res = decodeReceiptFromTransaction(tx, SIG);
  assert.equal(res.kind, 'RECIPIENT_SELECTION_REQUIRED');
  // Relayer paying only 5000 lamport tx fee must NOT be decoded as a SWAP
  assert.throws(
    () => decodeReceiptFromTransaction(tx, SIG, relayer),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNSUPPORTED_SHAPE'
  );
});

test('fee-only memo and empty ATA creation reject as UNSUPPORTED_SHAPE; native SOL transfer excludes Jito tip', () => {
  const jitoTip = 'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe';
  const memoTx: RpcParsedTransaction = {
    slot: 420000106,
    blockTime: 1780000106,
    transaction: { message: { accountKeys: [{ pubkey: SENDER, signer: true }] } },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [1_000_000_000],
      postBalances: [999_995_000],
      preTokenBalances: [],
      postTokenBalances: [],
    },
  };
  assert.throws(
    () => decodeReceiptFromTransaction(memoTx, SIG, SENDER),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNSUPPORTED_SHAPE'
  );

  // Native SOL transfer with a Jito tip: tip account excluded, exact recipient auto-selected
  const tipTransferTx: RpcParsedTransaction = {
    slot: 420000107,
    blockTime: 1780000107,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: SENDER, signer: true },
          { pubkey: RECIPIENT, signer: false },
          { pubkey: jitoTip, signer: false },
        ],
        instructions: [
          { program: 'system', programId: SYSTEM_PROGRAM_ID, parsed: { type: 'transfer', info: { source: SENDER, destination: RECIPIENT, lamports: 1_000_000_000 } } },
          { program: 'system', programId: SYSTEM_PROGRAM_ID, parsed: { type: 'transfer', info: { source: SENDER, destination: jitoTip, lamports: 1_000_000 } } },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [5_000_000_000, 0, 100_000],
      postBalances: [3_998_995_000, 1_000_000_000, 1_100_000],
      preTokenBalances: [],
      postTokenBalances: [],
    },
  };
  const tipRes = decodeReceiptFromTransaction(tipTransferTx, SIG);
  assert.equal(tipRes.kind, 'DECODED');
  if (tipRes.kind === 'DECODED') {
    assert.equal(tipRes.receipt.recipientWallet, RECIPIENT);
    assert.equal(tipRes.receipt.netAmountUi, '1');
    assert.equal(tipRes.receipt.eventType, 'NATIVE_SOL_TRANSFER');
  }
});

test('sell where priority fee exceeds SOL proceeds still decodes as SWAP', () => {
  const tx: RpcParsedTransaction = {
    slot: 420000108,
    blockTime: 1780000108,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: SENDER, signer: true },
          { pubkey: POOL_PDA, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 4_500_000, // 0.0045 SOL priority fee > 0.004 SOL proceeds
      preBalances: [1_000_000_000, 10_000_000_000],
      postBalances: [999_500_000, 9_996_000_000],
      preTokenBalances: [
        { accountIndex: 2, mint: MINT_A, owner: SENDER, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '100000000', decimals: 6 } },
      ],
      postTokenBalances: [
        { accountIndex: 2, mint: MINT_A, owner: SENDER, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '0', decimals: 6 } },
        { accountIndex: 3, mint: MINT_A, owner: POOL_PDA, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '100000000', decimals: 6 } },
      ],
    },
  };

  const res = decodeReceiptFromTransaction(tx, SIG);
  assert.equal(res.kind, 'DECODED');
  if (res.kind === 'DECODED') {
    assert.equal(res.receipt.recipientWallet, SENDER);
    assert.equal(res.receipt.eventType, 'SWAP');
    assert.equal(res.receipt.direction, 'OUT');
    assert.equal(res.receipt.counterpartySummary, 'Received ~0.004 SOL');
  }
});

test('mixed WSOL + Native SOL funding keeps both legs addressable via assetKind, and Token-2022 WSOL wrap maps pricingMint', () => {
  const mixedTx: RpcParsedTransaction = {
    slot: 420000109,
    blockTime: 1780000109,
    transaction: {
      message: {
        accountKeys: [
          { pubkey: RECIPIENT, signer: true },
          { pubkey: POOL_PDA, signer: false },
        ],
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [2_000_000_000, 10_000_000_000],
      postBalances: [1_899_995_000, 10_100_000_000],
      preTokenBalances: [
        { accountIndex: 2, mint: WRAPPED_SOL_MINT, owner: RECIPIENT, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '900000000', decimals: 9 } },
        { accountIndex: 3, mint: MINT_A, owner: POOL_PDA, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '100000000', decimals: 6 } },
      ],
      postTokenBalances: [
        { accountIndex: 2, mint: WRAPPED_SOL_MINT, owner: RECIPIENT, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '0', decimals: 9 } },
        { accountIndex: 3, mint: MINT_A, owner: POOL_PDA, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '0', decimals: 6 } },
        { accountIndex: 4, mint: WRAPPED_SOL_MINT, owner: POOL_PDA, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '900000000', decimals: 9 } },
        { accountIndex: 5, mint: MINT_A, owner: RECIPIENT, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '100000000', decimals: 6 } },
      ],
    },
  };

  const auto = decodeReceiptFromTransaction(mixedTx, SIG);
  assert.equal(auto.kind, 'DECODED');
  if (auto.kind === 'DECODED') {
    assert.equal(auto.receipt.mint, MINT_A);
    assert.equal(auto.receipt.otherLegs.length, 2);
    assert.ok(auto.receipt.otherLegs.some((l) => l.assetKind === 'spl' && l.amountUi === '0.9'));
    assert.ok(auto.receipt.otherLegs.some((l) => l.assetKind === 'native' && l.amountUi === '0.1'));
  }

  const nativeLeg = decodeReceiptFromTransaction(mixedTx, SIG, RECIPIENT, WRAPPED_SOL_MINT, 'native');
  assert.equal(nativeLeg.kind, 'DECODED');
  if (nativeLeg.kind === 'DECODED') {
    assert.equal(nativeLeg.receipt.assetKind, 'native');
    assert.equal(nativeLeg.receipt.netAmountUi, '0.1');
  }

  const splWsolLeg = decodeReceiptFromTransaction(mixedTx, SIG, RECIPIENT, WRAPPED_SOL_MINT, 'spl');
  assert.equal(splWsolLeg.kind, 'DECODED');
  if (splWsolLeg.kind === 'DECODED') {
    assert.equal(splWsolLeg.receipt.assetKind, 'spl');
    assert.equal(splWsolLeg.receipt.netAmountUi, '0.9');
  }

  // Token-2022 native mint wrap
  const t22WrapTx: RpcParsedTransaction = {
    slot: 420000110,
    blockTime: 1780000110,
    transaction: { message: { accountKeys: [{ pubkey: RECIPIENT, signer: true }] } },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [2_000_000_000],
      postBalances: [999_995_000],
      preTokenBalances: [],
      postTokenBalances: [
        { accountIndex: 2, mint: TOKEN_2022_NATIVE_MINT, owner: RECIPIENT, programId: TOKEN_2022_PROGRAM_ID, uiTokenAmount: { amount: '1000000000', decimals: 9 } },
      ],
    },
  };
  const t22Res = decodeReceiptFromTransaction(t22WrapTx, SIG);
  assert.equal(t22Res.kind, 'DECODED');
  if (t22Res.kind === 'DECODED') {
    assert.equal(t22Res.receipt.eventType, 'WRAP');
    assert.equal(t22Res.receipt.mint, TOKEN_2022_NATIVE_MINT);
    assert.equal(t22Res.receipt.pricingMint, WRAPPED_SOL_MINT);
  }
});

test('LP deposit classifies as EXCHANGE (not SWAP), and lossless string lamports preserve > MAX_SAFE_INTEGER precision', () => {
  const lpMint = 'LpMint1111111111111111111111111111111111111';
  const lpTx: RpcParsedTransaction = {
    slot: 420000111,
    blockTime: 1780000111,
    transaction: { message: { accountKeys: [{ pubkey: RECIPIENT, signer: true }, { pubkey: POOL_PDA, signer: false }] } },
    meta: {
      err: null,
      preTokenBalances: [
        { accountIndex: 2, mint: MINT_A, owner: RECIPIENT, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '50000000', decimals: 6 } },
      ],
      postTokenBalances: [
        { accountIndex: 2, mint: MINT_A, owner: RECIPIENT, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '0', decimals: 6 } },
        { accountIndex: 3, mint: MINT_A, owner: POOL_PDA, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '50000000', decimals: 6 } },
        { accountIndex: 4, mint: lpMint, owner: RECIPIENT, programId: SPL_TOKEN_PROGRAM_ID, uiTokenAmount: { amount: '10000000', decimals: 6 } },
      ],
    },
  };
  const lpRes = decodeReceiptFromTransaction(lpTx, SIG);
  assert.equal(lpRes.kind, 'DECODED');
  if (lpRes.kind === 'DECODED') {
    assert.equal(lpRes.receipt.eventType, 'EXCHANGE');
  }

  // Lossless string lamports beyond Number.MAX_SAFE_INTEGER (9007199254740992 -> 9007199254740993)
  const bigLamportsTx: RpcParsedTransaction = {
    slot: 420000112,
    blockTime: 1780000112,
    transaction: { message: { accountKeys: [{ pubkey: SENDER, signer: true }, { pubkey: RECIPIENT, signer: false }] } },
    meta: {
      err: null,
      fee: 5000,
      preBalances: ['1000000000', '9007199254740992'],
      postBalances: ['999994999', '9007199254740993'],
      preTokenBalances: [],
      postTokenBalances: [],
    },
  };
  const bigRes = decodeReceiptFromTransaction(bigLamportsTx, SIG);
  assert.equal(bigRes.kind, 'DECODED');
  if (bigRes.kind === 'DECODED') {
    assert.equal(bigRes.receipt.recipientWallet, RECIPIENT);
    assert.equal(bigRes.receipt.balanceDeltaRaw, '1');
  }

  // Unsafe JS number (> MAX_SAFE_INTEGER) fails closed
  const unsafeTx: RpcParsedTransaction = {
    slot: 420000113,
    blockTime: 1780000113,
    transaction: { message: { accountKeys: [{ pubkey: SENDER, signer: true }, { pubkey: RECIPIENT, signer: false }] } },
    meta: {
      err: null,
      preBalances: [1000000000, 9007199254740992],
      postBalances: [999999999, 9007199254740994],
      preTokenBalances: [],
      postTokenBalances: [],
    },
  };
  assert.throws(
    () => decodeReceiptFromTransaction(unsafeTx, SIG),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNSUPPORTED_SHAPE'
  );
});

test('surfaces FAILED_TRANSACTION, UNAVAILABLE_IN_RPC, MISSING_BLOCK_TIME, and empty-transfer errors explicitly', () => {
  assert.throws(
    () => decodeReceiptFromTransaction(null, SIG),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNAVAILABLE_IN_RPC'
  );

  assert.throws(
    () =>
      decodeReceiptFromTransaction(
        { slot: 1, blockTime: 1780000000, meta: { err: { InstructionError: [0, 'Custom'] } } },
        SIG
      ),
    (err: unknown) => err instanceof EvaluationError && err.code === 'FAILED_TRANSACTION'
  );

  assert.throws(
    () =>
      decodeReceiptFromTransaction(
        { slot: 1, blockTime: null, meta: { err: null, preTokenBalances: [], postTokenBalances: [] } },
        SIG
      ),
    (err: unknown) => err instanceof EvaluationError && err.code === 'MISSING_BLOCK_TIME'
  );

  assert.throws(
    () =>
      decodeReceiptFromTransaction(
        { slot: 1, blockTime: 1780000000, meta: { err: null, preTokenBalances: [], postTokenBalances: [] } },
        SIG
      ),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNSUPPORTED_SHAPE'
  );
});

test('rejects mid-transaction token account ownership change (SetAuthority) as UNSUPPORTED_SHAPE', () => {
  const tx: RpcParsedTransaction = {
    slot: 420000000,
    blockTime: 1780000000,
    meta: {
      err: null,
      preTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_A,
          owner: SENDER,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '100000000', decimals: 6 },
        },
      ],
    },
  };

  assert.throws(
    () => decodeReceiptFromTransaction(tx, SIG, RECIPIENT),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNSUPPORTED_SHAPE'
  );
});
