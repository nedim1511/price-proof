const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_MAP = new Map<string, number>(
  [...BASE58_ALPHABET].map((ch, i) => [ch, i])
);

export function decodeBase58(input: string): Uint8Array | null {
  if (!input || input.length > 128) return null;

  let zeros = 0;
  while (zeros < input.length && input[zeros] === '1') {
    zeros++;
  }

  const bytes: number[] = [];
  for (let i = zeros; i < input.length; i++) {
    const val = BASE58_MAP.get(input[i]);
    if (val === undefined) return null;
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[zeros + i] = bytes[bytes.length - 1 - i];
  }
  return out;
}

export function isValidSolanaSignature(sig: string): boolean {
  const decoded = decodeBase58(sig);
  return decoded !== null && decoded.length === 64;
}

export function isValidSolanaAddress(addr: string): boolean {
  const decoded = decodeBase58(addr);
  return decoded !== null && decoded.length === 32;
}

export function sanitizeSecretError(err: unknown, secrets: string[]): string {
  let msg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  for (const secret of secrets) {
    if (!secret) continue;
    msg = msg.split(secret).join('[REDACTED]');
    try {
      const url = new URL(secret);
      if (url.search) {
        msg = msg.split(url.search).join('?[REDACTED]');
      }
      const apiKeyParam = url.searchParams.get('api-key');
      if (apiKeyParam) {
        msg = msg.split(apiKeyParam).join('[REDACTED]');
      }
    } catch {
      // Literal scrub above handles non-URL secrets.
    }
  }
  return msg;
}
