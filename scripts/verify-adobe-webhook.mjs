import { signInLive } from "./lib/live-auth.mjs";
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const API = `${BASE}/api/v1`;

async function request(path, { method = "GET", body, cookie, headers } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...(headers ?? {}),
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
  const handshake = await fetch(`${API}/webhooks/adobe-sign`, {
    headers: { "x-adobesign-clientid": "local-webhook-client" },
  });
  assert(handshake.ok, "Adobe webhook handshake failed");

  const eventId = `verify-${Date.now()}`;
  const payload = {
    webhookNotificationId: eventId,
    event: "AGREEMENT_ACTION_REQUESTED",
    agreement: { id: "adobe-missing-agreement" },
  };
  const first = await request("/webhooks/adobe-sign", { method: "POST", body: payload });
  assert(first.res.ok, `Webhook store failed: ${JSON.stringify(first.json)}`);
  const second = await request("/webhooks/adobe-sign", { method: "POST", body: payload });
  assert(second.json.data?.status === "IGNORED_DUPLICATE", "Duplicate webhook was not ignored");

  const cookie = await signInLive({ apiBase: API, email: "eleanor.vance@premierproperties.co.uk", password: "PremierProps2026!", request });
  const processed = await request("/jobs/process?limit=10&reconcile=1", { method: "POST", cookie });
  assert(processed.res.ok, `Job process failed: ${JSON.stringify(processed.json)}`);

  console.log(JSON.stringify({ first: first.json.data, duplicate: second.json.data, processed: processed.json.data?.webhooks }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
