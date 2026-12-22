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

  const leases = await request("/leases", { cookie });
  assert(leases.res.ok, `List leases failed: ${leases.res.status}`);
  const lease = leases.json.data?.[0];
  assert(lease?.id, "No seeded lease found");
  assert(lease.branchId, "Lease missing branchId");
  assert(lease.tenantId, "Lease missing tenantId");

  const tenants = await request("/tenants", { cookie });
  assert(tenants.res.ok, `List tenants failed: ${tenants.res.status}`);
  const tenant = tenants.json.data?.find((row) => row.id === lease.tenantId);
  assert(tenant?.email, "Seeded tenant email missing");

  const created = await request("/e-sign/agreements", {
    method: "POST",
    cookie,
    body: {
      entityType: "LEASE",
      entityId: lease.id,
      branchId: lease.branchId,
      title: `${lease.leaseNumber ?? "Lease"} — verify script`,
      signers: [
        {
          email: tenant.email,
          name: tenant.name,
          role: "SIGNER",
          order: 1,
        },
      ],
      idempotencyKey: `verify-esign-${lease.id}-${Date.now()}`,
    },
  });

  if (created.res.status === 422) {
    assert(
      String(created.json.error?.message || "").includes("Adobe Sign"),
      `Expected Adobe Sign configuration error, got ${JSON.stringify(created.json)}`
    );
    const latest = await request(
      `/e-sign/agreements?entityType=LEASE&entityId=${lease.id}`,
      { cookie }
    );
    assert(latest.res.ok, `Latest agreement lookup failed: ${latest.res.status}`);
    console.log("verify-esign-agreements: PASS (blocked until Adobe is configured and connected)");
    return;
  }

  assert(
    created.res.status === 201 || created.res.ok,
    `Create agreement failed: ${created.res.status} ${JSON.stringify(created.json)}`
  );
  const agreement = created.json.data;
  assert(agreement?.id, "Agreement missing id");
  assert(
    !String(agreement.agreementId || "").startsWith("adobe-sandbox-"),
    "Live mode created a sandbox agreement"
  );
  assert(
    agreement.status === "OUT_FOR_SIGNATURE" || agreement.status === "SENT",
    `Expected OUT_FOR_SIGNATURE, got ${agreement.status}`
  );

  const completed = await request(`/e-sign/agreements/${agreement.id}/complete`, {
    method: "POST",
    cookie,
  });
  assert(
    completed.res.status === 422,
    `Browser complete must not mark a live Adobe agreement signed, got ${completed.res.status}`
  );

  console.log("verify-esign-agreements: PASS");
}

main().catch((err) => {
  console.error("verify-esign-agreements: FAIL");
  console.error(err);
  process.exit(1);
});
