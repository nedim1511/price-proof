import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeReceiptFromTransaction,
  formatTokenAmount,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
} from '../src/deltaDecoder.js';
import { RpcParsedTransaction } from '../src/solanaRpc.js';
import { EvaluationError } from '../src/types.js';

const MINT_A = 'ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82';
const MINT_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SENDER = 'Sender1111111111111111111111111111111111111';
const RECIPIENT = 'Recip11111111111111111111111111111111111111';
const RECIPIENT_2 = 'Recip22222222222222222222222222222222222222';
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
    assert.equal(result.receipt.autoSelectedRecipient, true);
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
          uiTokenAmount: { amount: '97500000', decimals: 6 }, // 2.5% transfer fee withheld
        },
      ],
    },
  };

  const result = decodeReceiptFromTransaction(tx, SIG, RECIPIENT);
  assert.equal(result.kind, 'DECODED');
  if (result.kind === 'DECODED') {
    assert.equal(result.receipt.netAmountUi, '97.5');
    assert.equal(result.receipt.tokenProgram, 'Token-2022');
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
  }

  const explicit = decodeReceiptFromTransaction(tx, SIG, RECIPIENT_2);
  assert.equal(explicit.kind, 'DECODED');
  if (explicit.kind === 'DECODED') {
    assert.equal(explicit.receipt.netAmountUi, '200');
  }
});

test('rejects multi-asset SPL swap shape as UNSUPPORTED_SHAPE', () => {
  const tx: RpcParsedTransaction = {
    slot: 420000000,
    blockTime: 1780000000,
    meta: {
      err: null,
      preTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_USDC,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '10000000', decimals: 6 },
        },
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '0', decimals: 6 },
        },
      ],
      postTokenBalances: [
        {
          accountIndex: 1,
          mint: MINT_USDC,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '0', decimals: 6 },
        },
        {
          accountIndex: 2,
          mint: MINT_A,
          owner: RECIPIENT,
          programId: SPL_TOKEN_PROGRAM_ID,
          uiTokenAmount: { amount: '20000000000', decimals: 6 },
        },
      ],
    },
  };

  assert.throws(
    () => decodeReceiptFromTransaction(tx, SIG, RECIPIENT),
    (err: unknown) => err instanceof EvaluationError && err.code === 'UNSUPPORTED_SHAPE'
  );
});

test('surfaces FAILED_TRANSACTION, UNAVAILABLE_IN_RPC, MISSING_BLOCK_TIME, and SOL-only errors explicitly', () => {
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
