const BASE58_SIG_REGEX = /^[1-9A-HJ-NP-Za-km-z]{64,96}$/;
const BASE58_ADDR_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidSolanaSignature(sig: string): boolean {
  return BASE58_SIG_REGEX.test(sig);
}

export function isValidSolanaAddress(addr: string): boolean {
  return BASE58_ADDR_REGEX.test(addr);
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
      // Not a URL, literal scrub above already handles it.
    }
  }
  return msg;
}
