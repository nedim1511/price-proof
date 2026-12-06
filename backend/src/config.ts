import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

function requireEnv(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

export interface AppConfig {
  port: number;
  frontendOrigins: string[];
  solanaRpcUrl: string;
  coingeckoApiKey: string;
  cacheTtlMs: number;
  cacheMaxEntries: number;
  rateLimitWindowMs: number;
  rateLimitMaxPerWindow: number;
}

export function loadConfig(): AppConfig {
  const rawOrigins = process.env.FRONTEND_ORIGIN?.trim() || 'http://localhost:4302';
  const frontendOrigins = rawOrigins
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return {
    port: Number(process.env.PORT || 3102),
    frontendOrigins,
    solanaRpcUrl: requireEnv('SOLANA_RPC_URL'),
    coingeckoApiKey: requireEnv('COINGECKO_API_KEY'),
    cacheTtlMs: Number(process.env.CACHE_TTL_MS || 5 * 60 * 1000),
    cacheMaxEntries: Number(process.env.CACHE_MAX_ENTRIES || 500),
    rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 60 * 1000),
    rateLimitMaxPerWindow: Number(process.env.RATE_LIMIT_MAX_PER_WINDOW || 30),
  };
}
