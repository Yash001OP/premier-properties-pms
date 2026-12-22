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

async function signIn(email, password) {
  return signInLive({ apiBase: API, email, password, request: typeof jsonRequest === "function" ? jsonRequest : request });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const cookie = await signIn(
    "eleanor.vance@premierproperties.co.uk",
    "PremierProps2026!"
  );

  const blocked = await request("/jobs/drive-reconcile", { method: "POST", cookie });
  assert(
    blocked.res.status === 403 || blocked.res.ok,
    `Unexpected reconcile status without force: ${blocked.res.status}`
  );

  const run = await request("/jobs/drive-reconcile?force=true", {
    method: "POST",
    cookie,
  });
  assert(run.res.ok, `Drive reconcile failed: ${run.res.status} ${JSON.stringify(run.json)}`);
  assert(typeof run.json.data?.checked === "number", "Reconcile missing checked count");

  const flags = await request("/integrations/drive/reconciliation", { cookie });
  assert(flags.res.ok, `List reconcile flags failed: ${flags.res.status}`);
  assert(Array.isArray(flags.json.data), "Flags payload is not an array");

  console.log(
    "verify-drive-reconcile: PASS",
    `checked=${run.json.data.checked}`,
    `missing=${run.json.data.missing}`,
    `moved=${run.json.data.moved}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
