import { CuratedExampleCase } from './types.js';

export const CURATED_EXAMPLES: CuratedExampleCase[] = [
  {
    slug: 'pool-creation-trap',
    routePath: '/case/pool-creation-trap',
    badge: 'Case 1 · Pool Creation Trap',
    title: 'GIGA Apr 25 — Post-Tx Top Pool Rejected',
    subtitle:
      "A younger Raydium GIGA/SOL pool post-dates this April 25 receipt; PriceProofs rejects post-tx pools and resolves the prior Meteora GIGA/USDC candle.",
    expectedStatus: 'OBSERVED',
    signature:
      '3K1VREYWhSpXx6vquSqpbpFEERRaKcWtza1uAY9zVWPVXW6CJazRyUFsJGySSnnzhLVjtjKEvMXXMQXZt8hYr7dj',
    recipientWallet: '4QXXp184iMKjL1ZTLrGtjMFvR2n2YhpUS1WypmzGaYB3',
    highlightSummary:
      'Post-tx pools filtered by pool_created_at <= blockTime · Resolves prior Meteora GIGA/USDC 1m close ($0.0018362)',
  },
  {
    slug: 'long-tail-dex',
    routePath: '/case/long-tail-dex',
    badge: 'Case 2 · Long-Tail Pump.fun + Look-Ahead',
    title: 'JIMMY (Token-2022) — Containing Candle Excluded',
    subtitle:
      'Long-tail Pump.fun Token-2022 receipt whose containing 1-minute candle crosses blockTime; PriceProofs enforces candleStart + 60 <= blockTime.',
    expectedStatus: 'OBSERVED',
    signature:
      '4m7qUEwzjkP8WDebNLs6sYe3gbaBTbAPWwEAbJCeuH2jSjNRcj4hXm4zLC8sKNeQpogzpGDyBZE8Ctd8aQhXM2WS',
    recipientWallet: 'GLxFDT4P67Kykhushnu9aycUotmQhYqrZd8zY2RgGXQU',
    highlightSummary:
      'Token-2022 settled delta · Containing minute candle excluded vs strictly completed prior close',
  },
  {
    slug: 'unresolved-receipt',
    routePath: '/case/unresolved-receipt',
    badge: 'Case 3 · Honest Abstention',
    title: 'OKKZ Pre-Pool — UNRESOLVED (Blank Price)',
    subtitle:
      'Received before the token’s tracked DEX pool existed; PriceProofs rejects post-tx pools and leaves price and USD value blank rather than fabricating $0.',
    expectedStatus: 'UNRESOLVED',
    signature:
      '5Lzs8ZmP8MXEyhx2fZoqzf1efFmhPzKVpv4gNoJr2xztpj5gua8N4KHqa9UCa67PyBvkF7FFCvGjiht7EJxjvUhj',
    recipientWallet: '4MrU2H1wu3gb4ho7ipZ86wWMXg9wKrgp86W83Mfmz3uW',
    highlightSummary:
      'Zero eligible pre-tx pools at blockTime · Price & USD value intentionally left blank',
  },
];

export function findExampleBySlug(slug: string): CuratedExampleCase | undefined {
  return CURATED_EXAMPLES.find((ex) => ex.slug === slug);
}
