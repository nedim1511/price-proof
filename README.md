# PriceProofs

**Documented, reproducible historical Solana token receipt valuations — free from post-transaction pool creation traps and look-ahead candle leakage.**

- **Live Web App:** [https://priceproofs.com](https://priceproofs.com)
- **Live API:** [https://api.priceproofs.com](https://api.priceproofs.com)
- **Demo Video (2m 52s):** [Watch on YouTube](https://youtu.be/_MDN8gi5mVM)

Built for the **CoinGecko × Superteam "Long Tail" Hackathon** (**Analytics, Data & Media** track).

> **Data Attribution:** Market data and historical 1-minute OHLCV candles are powered by CoinGecko — [Data provided by CoinGecko](https://www.coingecko.com/en/api).

---

## Why PriceProofs Exists

Historical pricing lookups on long-tail Solana DEX tokens routinely produce misleading valuations due to two real on-chain data traps verified against live mainnet data:

1. **Post-Transaction Pool Creation Trap (`pool_created_at > blockTime`):** Today's #1 ranked pool on `/tokens/{mint}/pools` frequently did not exist when an older transaction settled. Querying only the top current pool either returns empty OHLCV history or causes tools to fall back to distorted post-tx/current spot prices.
2. **Look-Ahead Candle Leakage (`candleStart + 60 > blockTime`):** Passing `before_timestamp=txBlockTime` to 1-minute OHLCV endpoints can return the **containing** minute candle whose `[candleStart, candleStart + 60)` window includes trades that occurred *after* `blockTime`.

PriceProofs solves both in a read-only, zero-wallet-connect analytical web app that outputs a side-by-side **Naïve vs. Defensible** comparison and a clean **`@media print` 1-page valuation workpaper** with honest statuses (`OBSERVED`, `THIN_MARKET`, `UNRESOLVED` — leaving price and USD value blank rather than fabricating `$0`).

---

## Screenshots

Captured directly from the live production app at [`https://priceproofs.com`](https://priceproofs.com).

### 1. Case 1 — Post-Transaction Pool Creation Trap Avoided (`GIGA`)
[Open live case →](https://priceproofs.com/app/cases/pool-creation-trap)

Today's `#1` ranked Raydium `GIGA/SOL` pool was created on `2026-05-01`, after this `2026-04-25` receipt settled. PriceProofs paginates through candidate pools, rejects every post-tx pool (**50 post-tx pools rejected** in the live mainnet capture; 48 at initial benchmark), and resolves the strictly prior Meteora `GIGA/USDC` 1m close (`$0.0018362`, `$207.43`).

![Case 1 — GIGA Post-Transaction Pool Creation Trap Avoided](docs/screenshots/case-1-giga-pool-trap.png)

### 2. Case 2 — Look-Ahead Containing Candle Excluded (`JIMMY`)
[Open live case →](https://priceproofs.com/app/cases/long-tail-dex)

The inline SVG 1-minute candle timeline shows the transaction timestamp (`TX 10:39:18 UTC`) slicing directly through the excluded red `CONTAINING 1M` candle (`10:39`), which creates a **`-5.30%` naïve valuation distortion** (`$51.22` naïve vs. `$54.09` observed from the strictly completed prior `10:35` candle).

![Case 2 — JIMMY Inline SVG Candle Chart and -5.30% Look-Ahead Gap](docs/screenshots/case-2-jimmy-lookahead.png)

### 3. Case 3 — Honest `UNRESOLVED` Abstention (`OKKZ`)
[Open live case →](https://priceproofs.com/app/cases/unresolved-receipt)

When a Token-2022 transfer settles before any tracked DEX pool existed (`0 / 1` eligible pre-tx pools, `1` post-tx pool rejected), PriceProofs marks the receipt `UNRESOLVED` and leaves both unit price and USD value **intentionally blank (`—`, never `$0`)**, with full audit notes explaining why.

![Case 3 — OKKZ Honest UNRESOLVED Valuation with Blank Price and Value](docs/screenshots/case-3-okkz-unresolved.png)

### 4. One-Page Printable PDF Workpaper Preview
Every valuation exports cleanly via **Print PDF** (`@media print`) into a single US Letter / A4 audit workpaper combining KPI totals, full un-truncated Solana settlement hashes, DEX candle OHLC, audit flags, the inline SVG candle chart, the Naïve vs. Defensible comparison, and CoinGecko attribution.

<p align="center">
  <img src="docs/screenshots/workpaper-1page-pdf-preview.png" alt="One-Page Printed PDF Valuation Workpaper Preview (JIMMY)" width="760" />
</p>

---

## Architecture & Stack

```text
priceproofs/
├── backend/    # Node.js + TypeScript + Express (port 3102, stateless + 5-min TTL cache + rate limit)
├── frontend/   # Standalone Angular 20 app (port 4302 dev proxy + @media print 1-page workpaper CSS)
├── deploy/     # PM2 ecosystem.config.cjs + Nginx HTTPS reverse-proxy template
└── .env.example
```

All API credentials (`SOLANA_RPC_URL` and `COINGECKO_API_KEY`) stay strictly server-side on the Express backend.

---

## Solana RPC & CoinGecko Onchain API Usage

### 1. Solana Archival RPC (`getTransaction`)
- Calls JSON-RPC `getTransaction(signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 })` (with automatic fallback to `maxSupportedTransactionVersion: 1` when `-32015` indicates a v1 transaction).
- Computes exact net settled asset deltas using **`BigInt` balance diffs** across `meta.preTokenBalances` / `meta.postTokenBalances` and `meta.preBalances` / `meta.postBalances`:
  - **SPL & Token-2022 transfers** — accurately captures inner instructions and on-chain Token-2022 withheld transfer fees without floating-point drift.
  - **DEX swaps & multi-asset legs** — identifies the signer wallet across major Solana DEX/AMM programs (Jupiter, Raydium, Meteora, Orca, Pump.fun, PumpSwap, Phoenix, Lifinity) and surfaces related swap legs alongside the valued asset.
  - **Native SOL transfers** — separates attributable native SOL transfers from network fees, ATA rent, and Jito MEV tips.
- Explicitly distinguishes:
  - `FAILED_TRANSACTION` (`meta.err !== null`)
  - `UNAVAILABLE_IN_RPC` (`result === null`)
  - `MISSING_BLOCK_TIME` (`blockTime === null`)
  - `UNSUPPORTED_SHAPE` (transactions with no attributable SPL/Token-2022 or native SOL balance delta such as memo/vote/fee-only txs, mid-tx ownership or mint changes like `SetAuthority`, missing pre/post balance snapshots, or unparseable/confidential Token-2022 balances)
  - `RECIPIENT_SELECTION_REQUIRED` (multi-recipient distributions or multi-leg swaps when `recipientWallet` / leg is omitted)

### 2. CoinGecko Pro Onchain API (`https://pro-api.coingecko.com/api/v3`)
Authenticated server-side via `x-cg-pro-api-key`:
1. `GET /onchain/networks/solana/tokens/{mint}` — token symbol, name, decimals metadata.
2. `GET /onchain/networks/solana/tokens/{mint}/pools?page={1..5}` — paginated pool discovery (bounded to 5 pages / 100 pools). Rejects every pool with `pool_created_at > txBlockTime` (preserving rejected higher-ranked pools for workpaper documentation).
3. `GET /onchain/networks/solana/pools/{pool_address}/ohlcv/minute?aggregate=1&before_timestamp={blockTime}&limit=65&currency=usd&token={mint}&include_empty_intervals=false` — probes up to the top 5 eligible pre-tx pools:
   - Always passes **explicit `token={mint}`** and **fails closed** unless CoinGecko's response confirms `meta.base.address === mint`.
   - Leaves empty-interval filling **disabled** (`include_empty_intervals=false`) so thin pools never synthesize fake flat candles.
   - Fetches 65 minute buckets so the 60-minute pre-transfer volume window is not truncated on active pools.
   - Enforces strict **`pool_created_at <= blockTime`** (millisecond precision) and **`candleStart + 60 <= blockTime`** filtering, isolating any containing candle in the selected pool for comparison.
   - Ranks eligible pre-tx pools by **observed pre-transfer candle volume and freshness**, not today's reserve/liquidity, and discloses pool discovery truncation (`POOL_DISCOVERY_TRUNCATED`) and unsampled eligible pools (`UNPROBED_ELIGIBLE_POOLS`).

### 3. Honest Classification Rules
- **`OBSERVED`**: Eligible pre-tx pool found, completed prior 1m candle closed `<= 60` minutes before `blockTime`, `>= $25 USD` 60m pre-tx volume, and `<= 10%` cross-pool spread (when `>= 2` comparable pools qualify).
- **`THIN_MARKET`**: Prior completed 1m candle exists within 24 hours, but candle age is `> 60` minutes, pre-tx volume is `< $25 USD`, or eligible pools diverge `> 10%`.
- **`UNRESOLVED`**: Zero eligible pre-tx pools confirmed at `blockTime` among checked pools, zero usable completed pre-tx candles within 24 hours, or unconfirmed denomination metadata. **Price and USD value remain blank (`null` / `—`), never `$0`.**

---

## Observed Mainnet Benchmark (15 Live Transactions)

We evaluated **15 live Solana mainnet transactions** end-to-end against archival Helius RPC (verified back to March 2025) + CoinGecko Pro API:

| # | Mainnet Case | Verdict / Error | Key Verified Behavior |
|---|--------------|-----------------|-----------------------|
| 1 | **GIGA Apr 25** (`3K1VREY...`) | `OBSERVED` (`$0.0018362`, `$207.43`) | **48 post-tx pools rejected** (incl. #1 Raydium pool created May 1, 2026); resolved via Meteora `GIGA/USDC` (`$644.97` pre-tx vol) |
| 2 | **GIGA #2 Apr 25** (`5ReK8a4...`) | `OBSERVED` (`$0.0018360`, `$56.50`) | Auto-selected recipient, 48 post-tx pools rejected |
| 3 | **JIMMY Pump.fun** (`4m7qUEw...`) | `OBSERVED` (`$0.0001841`, `$54.09`) | **Token-2022** delta; excluded containing look-ahead candle (`-5.30%` naïve distortion) on PumpSwap `JIMMY/SOL` |
| 4 | **JIMMY Clean** (`5sVoDp8...`) | `OBSERVED` (`$0.0001834`, `$0.03`) | Auto-selected Token-2022 recipient, candle closed 20s prior |
| 5 | **FLUXB (3% Fee)** (`5DkvxVf...`) | `OBSERVED` (`$0.0018689`, `$107.13`) | **Live Token-2022 transfer fee withheld on-chain** (`59,098.83` sent → `57,325.87` net credited; exact net delta valued) |
| 6 | **ACT Dec 2025** (`3oMYmcS...`) | `OBSERVED` (`$0.03949`, `$19.74`) | **~1-year archival receipt** (`2025-12-29T18:12:06Z`); **71 post-tx pools rejected**, `$20.5K` pre-tx vol on Raydium `ACT/SOL` |
| 7 | **ACT Apr 25** (`4D1HwCi...`) | `OBSERVED` (`$0.014072`, `$2,494.34`) | **70 post-tx pools rejected** across 100 checked; resolved on Raydium `ACT/SOL` |
| 8 | **BOME Apr 25** (`3aVqUHY...`) | `THIN_MARKET` (`$0.0005217`, `$4.49`) | **82 post-tx pools rejected**; flagged `LOW_PRE_TX_VOLUME_UNDER_25_USD` instead of overclaiming confidence |
| 9 | **SLERF** (`4JZfQDA...`) | `THIN_MARKET` (`$0.011497`) | Excluded look-ahead candle + flagged `LOW_PRE_TX_VOLUME_UNDER_25_USD` (`$1.58` vol) |
| 10 | **OKKZ Pre-Pool** (`5Lzs8Zm...`) | `UNRESOLVED` (blank price/value) | Token received prior to `OKKZ/USDT` pool creation; 1 post-tx pool rejected, 0 pre-tx pools, price left blank |
| 11 | **Zero-Decimal Transfer** (`wUY7xHC...`) | `UNRESOLVED` (blank price/value) | Clean integer delta (`2,290`) decoded with `decimals=0`, price/value left blank |
| 12 | **Multi-Recipient** (`4tkkhk4...`) | `RECIPIENT_SELECTION_REQUIRED` → `OBSERVED` | Prompted 2 choices when wallet omitted; resolved USDC quote-side `SOL/USDC` (`TARGET_IS_QUOTE_TOKEN`, `$1.0023`) |
| 13 | **Jupiter Swap** (`2A6bbRL...`) | `SWAP` (expanded decoder) | Originally rejected in v1 receipt-only mode; now decoded with signer-wallet swap leg detection & related legs |
| 14 | **Failed Tx** (`5RbfUqq...`) | `FAILED_TRANSACTION` (HTTP 422) | Explicitly surfaced `meta.err !== null` |
| 15 | **SOL-Only / Unknown Sig** (`3rRf6kN...` / `2222...`) | `NATIVE_SOL_TRANSFER` / `UNAVAILABLE_IN_RPC` (404) | Native SOL transfers now decoded (net of fees/rent/tips); unknown signatures explicitly return `404` |

---

## Local Development

### Prerequisites
- Node.js `>= 22` (tested on Node `v24.22.1`)
- An archival Solana RPC URL (e.g., Helius mainnet) and a CoinGecko Pro API key (`COINGECKO_API_KEY`)

### Setup

1. Copy `.env.example` into `backend/.env` and fill in your credentials:
   ```bash
   cp .env.example backend/.env
   ```
   Required variables in `backend/.env`:
   ```env
   HOST=127.0.0.1
   PORT=3102
   TRUST_PROXY=false
   API_BASE_URL=http://localhost:3102
   FRONTEND_ORIGIN=http://localhost:4302
   SOLANA_RPC_URL=https://mainnet.helius-rpc.com/?api-key=YOUR_HELIUS_KEY
   COINGECKO_API_KEY=YOUR_COINGECKO_PRO_API_KEY
   ```

2. Install and run backend (`http://localhost:3102`):
   ```bash
   cd backend
   npm install
   npm test
   npm run dev
   ```

3. Install and run Angular frontend (`http://localhost:4302`, proxies `/api` and `/health` to `http://localhost:3102`):
   ```bash
   cd frontend
   npm install
   npm start
   ```

4. Open `http://localhost:4302` (or direct case routes `/app/cases/pool-creation-trap`, `/app/cases/long-tail-dex`, `/app/cases/unresolved-receipt`).

---

## Production Deploy (PM2 + Nginx HTTPS)

1. Build both backend and frontend:
   ```bash
   cd backend && npm ci && npm run build
   cd ../frontend && npm ci && npm run build
   ```
2. Configure `backend/.env` with production URLs:
   ```env
   TRUST_PROXY=loopback
   API_BASE_URL=https://api.priceproofs.com
   FRONTEND_ORIGIN=https://priceproofs.com
   ```
3. Start the backend with PM2 using `deploy/ecosystem.config.cjs`:
   ```bash
   pm2 start deploy/ecosystem.config.cjs
   ```
4. Serve `frontend/dist/priceproofs-frontend/browser` on `https://priceproofs.com` and proxy `https://api.priceproofs.com` behind Nginx using `deploy/nginx-priceproofs.conf.example`.

---

## Disclaimer

PriceProofs provides informational historical market evidence only. It is not tax, accounting, or legal advice.
