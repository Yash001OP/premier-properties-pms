import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const CACHE_PATH = path.join(process.cwd(), "scripts", ".2fa-secrets.json");

function decodeBase32(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = secret.replace(/=+$/g, "").toUpperCase();
  let bits = "";
  for (const char of cleaned) {
    const val = alphabet.indexOf(char);
    if (val < 0) continue;
    bits += val.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secret, timestampMs = Date.now()) {
  const counter = Math.floor(timestampMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", decodeBase32(secret)).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

function readCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
  } catch {
    return {};
  }
}

function writeCache(cache) {
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2));
}

export function getSetCookie(res) {
  if (typeof res.headers.getSetCookie === "function") {
    return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  }
  const single = res.headers.get("set-cookie");
  return single ? single.split(",")[0].split(";")[0] : "";
}

export async function signInLive({
  apiBase,
  email,
  password,
  request,
}) {
  const cache = readCache();
  const cachedSecret = cache[email];
  const first = await request("/auth/sign-in", {
    method: "POST",
    body: {
      email,
      password,
      totpCode: cachedSecret ? generateTotpCode(cachedSecret) : undefined,
    },
  });
  if (!first.res.ok) {
    throw new Error(`Sign-in failed: ${first.res.status} ${JSON.stringify(first.json)}`);
  }
  let cookie = getSetCookie(first.res);
  const data = first.json?.data ?? first.json;

  if (data?.mfaSetupRequired) {
    const setup = await request("/auth/2fa", { cookie });
    if (!setup.res.ok) {
      throw new Error(`2FA setup failed: ${setup.res.status} ${JSON.stringify(setup.json)}`);
    }
    const secret = setup.json?.data?.secret ?? setup.json?.secret;
    cache[email] = secret;
    writeCache(cache);
    const confirm = await request("/auth/2fa?action=confirm", {
      method: "POST",
      cookie,
      body: { code: generateTotpCode(secret) },
    });
    if (!confirm.res.ok) {
      throw new Error(`2FA confirm failed: ${confirm.res.status} ${JSON.stringify(confirm.json)}`);
    }
  } else if (data?.mfaRequired) {
    if (!cachedSecret) {
      throw new Error(`2FA is enabled for ${email} but no local authenticator secret is cached`);
    }
    const verify = await request("/auth/2fa?action=verify", {
      method: "POST",
      cookie,
      body: { code: generateTotpCode(cachedSecret) },
    });
    if (!verify.res.ok) {
      throw new Error(`2FA verify failed: ${verify.res.status} ${JSON.stringify(verify.json)}`);
    }
  }

  return cookie;
}
