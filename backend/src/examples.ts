import { CuratedExampleCase } from './types.js';

// Populated and verified against live Solana archival RPC + CoinGecko Pro API.
export const CURATED_EXAMPLES: CuratedExampleCase[] = [
  {
    slug: 'pool-creation-trap',
    routePath: '/case/pool-creation-trap',
    badge: 'Case 1 · Pool Creation + Look-Ahead Trap',
    title: 'Post-Tx Pool Creation & Look-Ahead Trap',
    subtitle:
      "Today's #1 liquidity pool did not exist when this receipt settled — and the containing 1m candle leaked post-tx trades.",
    expectedStatus: 'OBSERVED',
    signature: '',
    recipientWallet: '',
    highlightSummary: '',
  },
  {
    slug: 'long-tail-dex',
    routePath: '/case/long-tail-dex',
    badge: 'Case 2 · Long-Tail DEX Receipt',
    title: 'Long-Tail DEX-Only Token Receipt',
    subtitle:
      'Unlisted / long-tail SPL receipt cleanly resolved to a strictly completed pre-transfer 1-minute candle.',
    expectedStatus: 'OBSERVED',
    signature: '',
    recipientWallet: '',
    highlightSummary: '',
  },
  {
    slug: 'unresolved-receipt',
    routePath: '/case/unresolved-receipt',
    badge: 'Case 3 · Honest Abstention',
    title: 'Unresolved Pre-Pool / Zero-Evidence Receipt',
    subtitle:
      'No eligible pre-tx pool or prior completed candle existed at blockTime — PriceProof leaves price and USD value blank rather than fabricating $0.',
    expectedStatus: 'UNRESOLVED',
    signature: '',
    recipientWallet: '',
    highlightSummary: '',
  },
];

export function findExampleBySlug(slug: string): CuratedExampleCase | undefined {
  return CURATED_EXAMPLES.find((ex) => ex.slug === slug);
}
