import { RateLimitError } from "@/server/http/errors";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export function assertRateLimit(
  key: string,
  limit: number,
  windowMs: number
): void {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }

  if (existing.count >= limit) {
    throw new RateLimitError(
      `Rate limit exceeded. Retry in ${Math.ceil((existing.resetAt - now) / 1000)}s.`
    );
  }

  existing.count += 1;
}

export function peekRateLimit(key: string): Bucket | undefined {
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= Date.now()) return undefined;
  return existing;
}

export function assertNotRateLimited(
  key: string,
  limit: number
): void {
  const existing = peekRateLimit(key);
  if (existing && existing.count >= limit) {
    throw new RateLimitError(
      `Rate limit exceeded. Retry in ${Math.ceil((existing.resetAt - Date.now()) / 1000)}s.`
    );
  }
}

export function recordRateLimitFailure(
  key: string,
  limit: number,
  windowMs: number
): void {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (1 >= limit) {
      throw new RateLimitError(
        `Rate limit exceeded. Retry in ${Math.ceil(windowMs / 1000)}s.`
      );
    }
    return;
  }

  existing.count += 1;
  if (existing.count >= limit) {
    throw new RateLimitError(
      `Rate limit exceeded. Retry in ${Math.ceil((existing.resetAt - now) / 1000)}s.`
    );
  }
}

export function resetRateLimit(key: string): void {
  buckets.delete(key);
}

export function clearRateLimitStore(): void {
  buckets.clear();
}
