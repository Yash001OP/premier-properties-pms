import IORedis from "ioredis";

let shared: IORedis | null = null;

export function getRedisUrl(): string {
  return process.env.REDIS_URL?.trim() || "redis://localhost:6379";
}

export function createRedisConnection(): IORedis {
  return new IORedis(getRedisUrl(), {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  });
}

export function getSharedRedis(): IORedis {
  if (!shared) {
    shared = createRedisConnection();
  }
  return shared;
}

export async function pingRedis(): Promise<boolean> {
  try {
    const redis = getSharedRedis();
    const result = await redis.ping();
    return result === "PONG";
  } catch {
    return false;
  }
}
