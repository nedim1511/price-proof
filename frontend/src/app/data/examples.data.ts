import { CuratedExampleCase } from '../models/workpaper.models';

export interface EdgeCaseProbe {
  label: string;
  token: string;
  category: string;
  description: string;
  signature: string;
  recipientWallet?: string;
}

export const FALLBACK_EXAMPLES: CuratedExampleCase[] = [
  {
    slug: 'pool-creation-trap',
    routePath: '/app/cases/pool-creation-trap',
    badge: 'Pool Creation Trap',
    title: 'GIGA · Post-Tx Top Pool Rejected',
    subtitle:
      "Today's top Raydium GIGA/SOL pool was created after this April 25 transfer. PriceProofs excludes post-tx pools and resolves the prior Meteora GIGA/USDC close.",
    expectedStatus: 'OBSERVED',
    signature:
      '3K1VREYWhSpXx6vquSqpbpFEERRaKcWtza1uAY9zVWPVXW6CJazRyUFsJGySSnnzhLVjtjKEvMXXMQXZt8hYr7dj',
    recipientWallet: '4QXXp184iMKjL1ZTLrGtjMFvR2n2YhpUS1WypmzGaYB3',
    highlightSummary: 'Resolves prior Meteora GIGA/USDC 1m close ($0.0018362)',
  },
  {
    slug: 'long-tail-dex',
    routePath: '/app/cases/long-tail-dex',
    badge: 'Look-Ahead Candle',
    title: 'JIMMY · Containing Candle Excluded',
    subtitle:
      'Long-tail Pump.fun Token-2022 receipt whose containing 1-minute candle crosses blockTime. PriceProofs enforces strictly completed prior candles.',
    expectedStatus: 'OBSERVED',
    signature:
      '4m7qUEwzjkP8WDebNLs6sYe3gbaBTbAPWwEAbJCeuH2jSjNRcj4hXm4zLC8sKNeQpogzpGDyBZE8Ctd8aQhXM2WS',
    recipientWallet: 'GLxFDT4P67Kykhushnu9aycUotmQhYqrZd8zY2RgGXQU',
    highlightSummary: 'Token-2022 settled delta · Containing minute candle excluded',
  },
  {
    slug: 'unresolved-receipt',
    routePath: '/app/cases/unresolved-receipt',
    badge: 'Honest Abstention',
    title: 'OKKZ · Pre-Pool Unresolved Receipt',
    subtitle:
      'Received before any tracked DEX pool existed. PriceProofs rejects post-tx pools and leaves price and USD value blank rather than fabricating $0.',
    expectedStatus: 'UNRESOLVED',
    signature:
      '5Lzs8ZmP8MXEyhx2fZoqzf1efFmhPzKVpv4gNoJr2xztpj5gua8N4KHqa9UCa67PyBvkF7FFCvGjiht7EJxjvUhj',
    recipientWallet: '4MrU2H1wu3gb4ho7ipZ86wWMXg9wKrgp86W83Mfmz3uW',
    highlightSummary: 'Zero eligible pre-tx pools · Price intentionally left blank',
  },
];

export const EDGE_CASE_PROBES: EdgeCaseProbe[] = [
  {
    label: 'FLUXB (3% Fee)',
    token: 'FLUXB',
    category: 'Token-2022 Transfer Fee',
    description: 'Verifies net settled balance delta after Token-2022 protocol transfer fee withholding.',
    signature:
      '5DkvxVfzCw5GZEEbeF7w7haesJ7kATsobzgfB7FZWoE8mw5rYa4GGbdRLotiy86fpGbYabJTqskwn9HdcrqPCx7U',
  },
  {
    label: 'ACT Dec 2025',
    token: 'ACT',
    category: 'Archival · 71 Pools Rejected',
    description: 'Deep archival lookup paginating across dozens of post-tx pools to isolate pre-transfer liquidity.',
    signature:
      '3oMYmcSEtnhMLw7CR6AaC8WfNcmCSS8PSYGqZePyX2P5ThNAZuGvCrvHiRzDhUhX9sJjYmtUSb3uaGmZ2GasvL5d',
  },
  {
    label: 'BOME Apr 25',
    token: 'BOME',
    category: 'Thin Market · 82 Pools Rejected',
    description: 'Flags low pre-transfer liquidity as THIN_MARKET while rejecting 82 post-tx candidate pools.',
    signature:
      '3aVqUHYvx4Fp6NtYmYi5KgvrSvvMrkkW2Ww3EHgYS9qtKqjmkUoXNdJLGrQthXfCmac9Vfmez7cywcUHCot6JvWd',
    recipientWallet: '4SQfhJ4uAs8LJhgZerfbpH2vrmKrp3WJGJfSTq8qpqtx',
  },
  {
    label: 'Multi-Recipient Tx',
    token: 'SPL',
    category: 'Auto-Prompt Picker',
    description: 'Demonstrates automatic recipient disambiguation when a single transaction credits multiple wallets.',
    signature:
      '4tkkhk4V7cXbsEMdPjPZw9cq8NJ3kWKVYAN4PWUFmp6HTM3RW5eMgX8VtLtbqrhF4wnNZpMnu7C8KNKpfEDQDUU8',
  },
];
