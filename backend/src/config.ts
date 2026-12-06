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

export function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid positive integer for environment variable ${name}: ${raw}`);
  }
  return parsed;
}

export function parseTrustProxyEnv(raw?: string): boolean | number | string {
  const val = raw?.trim().toLowerCase();
  if (!val || val === 'false' || val === '0') return false;
  if (val === 'true') return true;
  if (val === 'loopback' || val === 'linklocal' || val === 'uniquelocal') return val;
  const num = Number(val);
  if (Number.isInteger(num) && num > 0) return num;
  throw new Error(`Invalid TRUST_PROXY setting: ${raw}`);
}

export interface AppConfig {
  host: string;
  port: number;
  trustProxy: boolean | number | string;
  frontendOrigins: string[];
  solanaRpcUrl: string;
  coingeckoApiKey: string;
  cacheTtlMs: number;
  cacheMaxEntries: number;
  rateLimitWindowMs: number;
  rateLimitMaxPerWindow: number;
  requestDeadlineMs: number;
}

export function loadConfig(): AppConfig {
  const rawOrigins = process.env.FRONTEND_ORIGIN?.trim() || 'http://localhost:4302';
  const frontendOrigins = rawOrigins
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return {
    host: process.env.HOST?.trim() || '127.0.0.1',
    port: parsePositiveIntEnv('PORT', 3102),
    trustProxy: parseTrustProxyEnv(process.env.TRUST_PROXY),
    frontendOrigins,
    solanaRpcUrl: requireEnv('SOLANA_RPC_URL'),
    coingeckoApiKey: requireEnv('COINGECKO_API_KEY'),
    cacheTtlMs: parsePositiveIntEnv('CACHE_TTL_MS', 5 * 60 * 1000),
    cacheMaxEntries: parsePositiveIntEnv('CACHE_MAX_ENTRIES', 500),
    rateLimitWindowMs: parsePositiveIntEnv('RATE_LIMIT_WINDOW_MS', 60 * 1000),
    rateLimitMaxPerWindow: parsePositiveIntEnv('RATE_LIMIT_MAX_PER_WINDOW', 30),
    requestDeadlineMs: parsePositiveIntEnv('REQUEST_DEADLINE_MS', 25_000),
  };
}
