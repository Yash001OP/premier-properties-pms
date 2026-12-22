import { signInLive } from "./lib/live-auth.mjs";
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const API = `${BASE}/api/v1`;

async function request(path, { method = "GET", body, cookie } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { res, json };
}

function getSetCookie(res) {
  if (typeof res.headers.getSetCookie === "function") {
    return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  }
  const single = res.headers.get("set-cookie");
  return single ? single.split(",")[0].split(";")[0] : "";
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const cookie = await signInLive({ apiBase: API, email: "eleanor.vance@premierproperties.co.uk", password: "PremierProps2026!", request });

  const status = await request("/integrations/google-drive/status", { cookie });
  assert(status.res.ok, `Drive status failed: ${status.res.status}`);

  const auth = await request("/integrations/google-drive/auth-url", { cookie });
  assert(auth.res.ok, `Drive auth-url failed: ${auth.res.status}`);

  const poc = await request("/integrations/google-drive/poc", { method: "POST", cookie });
  if (!status.json.data?.connected) {
    assert(!poc.res.ok, "POC should fail until Drive is connected");
  } else {
    assert(poc.res.ok, `Drive POC failed: ${JSON.stringify(poc.json)}`);
    assert(poc.json.data?.openUrl, "POC did not return an open URL");
  }

  console.log(JSON.stringify({ status: status.json.data, authConfigured: auth.json.data?.configured, pocStatus: poc.res.status }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
