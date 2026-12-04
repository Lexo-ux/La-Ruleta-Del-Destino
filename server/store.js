/**
 * Small key/value store for room state.
 *
 * - Upstash Redis (Vercel Marketplace) when its REST env vars are present:
 *   persistent and with atomic compare-and-set. Recommended.
 * - Vercel Runtime Cache otherwise (no setup needed, regional and ephemeral,
 *   which is fine for rooms that only live while an Activity is open).
 * - In-memory map for local development (`npm run dev`).
 */

const ROOM_TTL_SECONDS = 60 * 60 * 6;

const CAS_SCRIPT = `
local cur = redis.call('GET', KEYS[1])
local v = 0
if cur then v = tonumber(cjson.decode(cur).version) or 0 end
if v ~= tonumber(ARGV[1]) then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3]))
return 1
`;

function createRedisStore(url, token) {
  async function command(args) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`Redis ${res.status}`);
    const data = await res.json();
    if (data.error) throw new Error(`Redis: ${data.error}`);
    return data.result;
  }

  return {
    kind: 'redis',
    async get(key) {
      const raw = await command(['GET', key]);
      return raw ? JSON.parse(raw) : null;
    },
    async set(key, value, ttl = ROOM_TTL_SECONDS) {
      await command(['SET', key, JSON.stringify(value), 'EX', String(ttl)]);
    },
    // Writes only if the stored version still equals `expectedVersion`
    // (0 = key must not exist yet).
    async compareAndSet(key, expectedVersion, value, ttl = ROOM_TTL_SECONDS) {
      const ok = await command([
        'EVAL',
        CAS_SCRIPT,
        '1',
        key,
        String(expectedVersion),
        JSON.stringify(value),
        String(ttl),
      ]);
      return ok === 1;
    },
  };
}

function createRuntimeCacheStore() {
  let cachePromise = null;
  const getCacheInstance = () => {
    if (!cachePromise) {
      cachePromise = import('@vercel/functions').then(({ getCache }) =>
        getCache({ namespace: 'ruleta' })
      );
    }
    return cachePromise;
  };

  return {
    kind: 'runtime-cache',
    async get(key) {
      const cache = await getCacheInstance();
      return (await cache.get(key)) ?? null;
    },
    async set(key, value, ttl = ROOM_TTL_SECONDS) {
      const cache = await getCacheInstance();
      await cache.set(key, value, { ttl, name: 'ruleta-room' });
    },
    async compareAndSet(key, expectedVersion, value, ttl = ROOM_TTL_SECONDS) {
      // No atomic CAS available: best-effort check. Edits come from people
      // clicking, so collisions are rare.
      const current = await this.get(key);
      const currentVersion = current && typeof current.version === 'number' ? current.version : 0;
      if (currentVersion !== expectedVersion) return false;
      await this.set(key, value, ttl);
      return true;
    },
  };
}

export function createMemoryStore() {
  const map = new Map();
  return {
    kind: 'memory',
    async get(key) {
      const entry = map.get(key);
      if (!entry) return null;
      if (entry.expiresAt < Date.now()) {
        map.delete(key);
        return null;
      }
      return structuredClone(entry.value);
    },
    async set(key, value, ttl = ROOM_TTL_SECONDS) {
      map.set(key, { value: structuredClone(value), expiresAt: Date.now() + ttl * 1000 });
    },
    async compareAndSet(key, expectedVersion, value, ttl = ROOM_TTL_SECONDS) {
      const current = await this.get(key);
      const currentVersion = current && typeof current.version === 'number' ? current.version : 0;
      if (currentVersion !== expectedVersion) return false;
      await this.set(key, value, ttl);
      return true;
    },
  };
}

let defaultStore = null;

export function getDefaultStore() {
  if (defaultStore) return defaultStore;
  const env = globalThis.process?.env || {};
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    defaultStore = createRedisStore(url, token);
  } else if (env.VERCEL) {
    defaultStore = createRuntimeCacheStore();
  } else {
    defaultStore = createMemoryStore();
  }
  return defaultStore;
}
