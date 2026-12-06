import { EvaluationError } from './types.js';
import { sanitizeSecretError } from './validation.js';

export interface TokenMetadata {
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
}

export interface RawPoolItem {
  id: string;
  address: string;
  name: string;
  dex: string;
  poolCreatedAt: string | null;
  baseTokenAddress: string;
  quoteTokenAddress: string;
  reserveInUsd: number | null;
  volume24hUsd: number | null;
  baseTokenPriceUsd: number | null;
  quoteTokenPriceUsd: number | null;
  tokenPriceUsd: number | null;
}

export interface RawOhlcvResponse {
  baseAddress: string | null;
  quoteAddress: string | null;
  candles: Array<[number, number, number, number, number, number]>;
}

export interface MarketDataClient {
  getTokenMetadata(mint: string, signal?: AbortSignal): Promise<TokenMetadata | null>;
  getTokenPoolsPage(mint: string, page: number, signal?: AbortSignal): Promise<RawPoolItem[]>;
  getPoolMinuteOhlcv(
    poolAddress: string,
    mint: string,
    beforeTimestamp: number,
    limit?: number,
    signal?: AbortSignal
  ): Promise<RawOhlcvResponse>;
}

function parseNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function stripNetworkPrefix(id: unknown): string {
  if (typeof id !== 'string') return '';
  return id.startsWith('solana_') ? id.slice('solana_'.length) : id;
}

export class CoinGeckoProClient implements MarketDataClient {
  private readonly baseUrl = 'https://pro-api.coingecko.com/api/v3';
  private readonly apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  private async requestJson<T>(
    path: string,
    allow404 = false,
    outerSignal?: AbortSignal
  ): Promise<T | null> {
    const url = `${this.baseUrl}${path}`;
    let lastErr: unknown;

    for (let attempt = 0; attempt < 2; attempt++) {
      if (outerSignal?.aborted) {
        throw new EvaluationError(
          'UPSTREAM_ERROR',
          'Market data request timed out before completion.',
          504
        );
      }

      const timeoutSignal = AbortSignal.timeout(15_000);
      const signal = outerSignal
        ? AbortSignal.any([outerSignal, timeoutSignal])
        : timeoutSignal;

      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            'x-cg-pro-api-key': this.apiKey,
            accept: 'application/json',
          },
          signal,
        });

        if (allow404 && res.status === 404) {
          return null;
        }

        if (res.status === 429) {
          console.warn('[priceproofs-backend] CoinGecko upstream returned HTTP 429');
          throw new EvaluationError(
            'RATE_LIMITED',
            'Upstream market data provider is temporarily rate-limiting requests. Please retry shortly.',
            429
          );
        }

        if (res.status >= 500 && attempt === 0 && !outerSignal?.aborted) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          console.warn(
            `[priceproofs-backend] CoinGecko HTTP ${res.status}:`,
            sanitizeSecretError(text, [this.apiKey]).slice(0, 200)
          );
          throw new EvaluationError(
            'UPSTREAM_ERROR',
            `CoinGecko market data API returned HTTP ${res.status}.`,
            502
          );
        }

        return (await res.json()) as T;
      } catch (err) {
        if (err instanceof EvaluationError) {
          throw err;
        }
        lastErr = err;
        if (attempt === 0 && !outerSignal?.aborted) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
      }
    }

    console.warn(
      '[priceproofs-backend] CoinGecko transport failure:',
      sanitizeSecretError(lastErr, [this.apiKey])
    );
    throw new EvaluationError(
      'UPSTREAM_ERROR',
      'CoinGecko market data request timed out or failed to connect.',
      502
    );
  }

  async getTokenMetadata(mint: string, signal?: AbortSignal): Promise<TokenMetadata | null> {
    type ApiTokenResp = {
      data?: {
        attributes?: {
          symbol?: string;
          name?: string;
          decimals?: number;
          image_url?: string;
          coingecko_coin_id?: string | null;
        };
      };
    };

    const json = await this.requestJson<ApiTokenResp>(
      `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}`,
      true,
      signal
    );
    const attrs = json?.data?.attributes;
    if (!attrs) return null;

    return {
      symbol: attrs.symbol?.trim() || null,
      name: attrs.name?.trim() || null,
      decimals: typeof attrs.decimals === 'number' ? attrs.decimals : null,
      imageUrl: attrs.image_url?.trim() || null,
      coingeckoCoinId: attrs.coingecko_coin_id ?? null,
    };
  }

  async getTokenPoolsPage(
    mint: string,
    page: number,
    signal?: AbortSignal
  ): Promise<RawPoolItem[]> {
    type ApiPoolItem = {
      id?: string;
      attributes?: {
        address?: string;
        name?: string;
        pool_created_at?: string | null;
        reserve_in_usd?: string | number | null;
        volume_usd?: { h24?: string | number | null };
        base_token_price_usd?: string | number | null;
        quote_token_price_usd?: string | number | null;
        token_price_usd?: string | number | null;
      };
      relationships?: {
        dex?: { data?: { id?: string } };
        base_token?: { data?: { id?: string } };
        quote_token?: { data?: { id?: string } };
      };
    };
    type ApiPoolsResp = { data?: ApiPoolItem[] };

    const json = await this.requestJson<ApiPoolsResp>(
      `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/pools?page=${page}`,
      true,
      signal
    );

    const rows = json?.data ?? [];
    const results: RawPoolItem[] = [];
    for (const row of rows) {
      const address = row.attributes?.address?.trim();
      if (!address) continue;
      results.push({
        id: row.id ?? `solana_${address}`,
        address,
        name: row.attributes?.name?.trim() || address,
        dex: row.relationships?.dex?.data?.id?.trim() || 'unknown',
        poolCreatedAt: row.attributes?.pool_created_at ?? null,
        baseTokenAddress: stripNetworkPrefix(row.relationships?.base_token?.data?.id),
        quoteTokenAddress: stripNetworkPrefix(row.relationships?.quote_token?.data?.id),
        reserveInUsd: parseNullableNumber(row.attributes?.reserve_in_usd),
        volume24hUsd: parseNullableNumber(row.attributes?.volume_usd?.h24),
        baseTokenPriceUsd: parseNullableNumber(row.attributes?.base_token_price_usd),
        quoteTokenPriceUsd: parseNullableNumber(row.attributes?.quote_token_price_usd),
        tokenPriceUsd: parseNullableNumber(row.attributes?.token_price_usd),
      });
    }
    return results;
  }

  async getPoolMinuteOhlcv(
    poolAddress: string,
    mint: string,
    beforeTimestamp: number,
    limit = 65,
    signal?: AbortSignal
  ): Promise<RawOhlcvResponse> {
    type ApiOhlcvResp = {
      data?: {
        attributes?: {
          ohlcv_list?: unknown[];
        };
      };
      meta?: {
        base?: { address?: string };
        quote?: { address?: string };
      };
    };

    const path =
      `/onchain/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/minute` +
      `?aggregate=1&before_timestamp=${Math.floor(beforeTimestamp)}` +
      `&limit=${limit}&currency=usd&token=${encodeURIComponent(mint)}` +
      `&include_empty_intervals=false`;

    const json = await this.requestJson<ApiOhlcvResp>(path, true, signal);
    if (!json) {
      return { baseAddress: null, quoteAddress: null, candles: [] };
    }

    const rawList = json.data?.attributes?.ohlcv_list ?? [];
    const candles: Array<[number, number, number, number, number, number]> = [];
    for (const item of rawList) {
      if (!Array.isArray(item) || item.length < 6) continue;
      const nums = item.slice(0, 6).map(Number);
      if (nums.every((n) => Number.isFinite(n))) {
        candles.push([nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]]);
      }
    }

    return {
      baseAddress: json.meta?.base?.address?.trim() || null,
      quoteAddress: json.meta?.quote?.address?.trim() || null,
      candles,
    };
  }
}
