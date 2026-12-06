import { CuratedExampleCase } from './types.js';

export const CURATED_EXAMPLES: CuratedExampleCase[] = [
  {
    slug: 'pool-creation-trap',
    routePath: '/case/pool-creation-trap',
    badge: 'Case 1 · Pool Creation Trap',
    title: 'GIGA Apr 25 — 48 Post-Tx Pools Rejected',
    subtitle:
      "Today's #1 pool (Raydium GIGA/SOL, created May 1, 2026) did not exist when this April 25 receipt settled; PriceProof resolves the prior Meteora GIGA/USDC candle instead.",
    expectedStatus: 'OBSERVED',
    signature:
      '3K1VREYWhSpXx6vquSqpbpFEERRaKcWtza1uAY9zVWPVXW6CJazRyUFsJGySSnnzhLVjtjKEvMXXMQXZt8hYr7dj',
    recipientWallet: '4QXXp184iMKjL1ZTLrGtjMFvR2n2YhpUS1WypmzGaYB3',
    highlightSummary:
      '48 post-tx pools rejected · Meteora GIGA/USDC prior 1m close $0.0018362 ($207.43) vs post-tx #1 pool spot $0.001173',
  },
  {
    slug: 'long-tail-dex',
    routePath: '/case/long-tail-dex',
    badge: 'Case 2 · Long-Tail Pump.fun + Look-Ahead',
    title: 'JIMMY (Token-2022) — -5.30% Look-Ahead Candle Excluded',
    subtitle:
      'Long-tail Pump.fun Token-2022 receipt where the containing 1-minute candle included post-tx trades (-5.30% lower); PriceProof enforces candleStart + 60 <= blockTime.',
    expectedStatus: 'OBSERVED',
    signature:
      '4m7qUEwzjkP8WDebNLs6sYe3gbaBTbAPWwEAbJCeuH2jSjNRcj4hXm4zLC8sKNeQpogzpGDyBZE8Ctd8aQhXM2WS',
    recipientWallet: 'GLxFDT4P67Kykhushnu9aycUotmQhYqrZd8zY2RgGXQU',
    highlightSummary:
      'Token-2022 balance delta · Containing look-ahead candle ($0.0001744) excluded vs strictly prior close ($0.0001841, -5.30% gap)',
  },
  {
    slug: 'unresolved-receipt',
    routePath: '/case/unresolved-receipt',
    badge: 'Case 3 · Honest Abstention',
    title: 'OKKZ Pre-Pool Receipt — UNRESOLVED (Blank Price)',
    subtitle:
      'Received before the token’s first CoinGecko-tracked DEX pool opened; PriceProof rejects the post-tx pool and leaves price and USD value blank rather than fabricating $0.',
    expectedStatus: 'UNRESOLVED',
    signature:
      '5Lzs8ZmP8MXEyhx2fZoqzf1efFmhPzKVpv4gNoJr2xztpj5gua8N4KHqa9UCa67PyBvkF7FFCvGjiht7EJxjvUhj',
    recipientWallet: '4MrU2H1wu3gb4ho7ipZ86wWMXg9wKrgp86W83Mfmz3uW',
    highlightSummary:
      '1 post-tx pool rejected · 0 pre-tx pools at blockTime · Price & USD value intentionally left blank',
  },
];

export function findExampleBySlug(slug: string): CuratedExampleCase | undefined {
  return CURATED_EXAMPLES.find((ex) => ex.slug === slug);
}
