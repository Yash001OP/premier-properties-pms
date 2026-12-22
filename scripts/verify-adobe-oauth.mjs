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

  const authUrl = await request("/integrations/adobe-sign/auth-url", { cookie });
  assert(authUrl.res.ok, `Adobe auth-url failed: ${authUrl.res.status}`);
  assert(typeof authUrl.json.data?.state === "string", "Adobe auth-url missing state");

  const status = await request("/integrations/adobe-sign/status", { cookie });
  assert(status.res.ok, `Adobe status failed: ${status.res.status}`);

  const leases = await request("/leases", { cookie });
  const lease = leases.json.data?.[0];
  assert(lease?.id && lease.branchId, "No seeded lease for agreement create");
  assert(lease.tenantId, "Lease is missing tenantId");

  const created = await request("/e-sign/agreements", {
    method: "POST",
    cookie,
    body: {
      entityType: "LEASE",
      entityId: lease.id,
      branchId: lease.branchId,
      title: "Verify Adobe agreement",
      signers: [{ email: "tenant.verify@example.com", name: "Verify Tenant" }],
    },
  });

  if (!authUrl.json.data?.configured) {
    assert(
      created.res.status === 422,
      `Live e-sign must fail without Adobe credentials, got ${created.res.status}`
    );
    assert(
      String(created.json.error?.message || "").includes("Adobe Sign"),
      "Missing Adobe configuration error"
    );
    const sandbox = await request("/integrations/adobe-sign/callback?sandbox=1", { cookie });
    assert(
      sandbox.res.status === 422,
      `Sandbox connect must be rejected in live mode, got ${sandbox.res.status}`
    );
    console.log("verify-adobe-oauth: PASS (live Adobe credentials still required)");
    return;
  }

  assert(created.res.status === 201, `Create agreement failed: ${created.res.status} ${JSON.stringify(created.json)}`);
  assert(created.json.data?.agreementId, "agreementId not stored");
  assert(
    !String(created.json.data.agreementId).startsWith("adobe-sandbox-"),
    "Live mode must not create sandbox agreements"
  );

  const fetched = await request(`/e-sign/agreements/${created.json.data.id}`, { cookie });
  assert(fetched.res.ok, `Get agreement failed: ${fetched.res.status}`);
  assert(
    fetched.json.data?.agreementId === created.json.data.agreementId,
    "Stored agreementId mismatch"
  );

  console.log("verify-adobe-oauth: PASS", created.json.data.agreementId);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
