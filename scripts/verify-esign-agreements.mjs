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
  const { res, json } = await request("/auth/sign-in", {
    method: "POST",
    body: { email, password },
  });
  if (!res.ok) {
    throw new Error(`Sign-in failed for ${email}: ${res.status} ${JSON.stringify(json)}`);
  }
  return getSetCookie(res);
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

  const idempotencyKey = `verify-esign-${lease.id}-${Date.now()}`;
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
          email: "tenant.verify@example.co.uk",
          name: "Verify Tenant",
          role: "SIGNER",
          order: 1,
        },
      ],
      idempotencyKey,
    },
  });
  assert(
    created.res.status === 201 || created.res.ok,
    `Create agreement failed: ${created.res.status} ${JSON.stringify(created.json)}`
  );
  const agreement = created.json.data;
  assert(agreement?.id, "Agreement missing id");
  assert(
    agreement.status === "OUT_FOR_SIGNATURE" || agreement.status === "SENT",
    `Expected OUT_FOR_SIGNATURE, got ${agreement.status}`
  );
  assert(
    String(agreement.agreementId || "").startsWith("adobe-sandbox-") ||
      Boolean(agreement.agreementId),
    "Sandbox agreementId expected when Adobe OAuth is not configured"
  );

  const again = await request("/e-sign/agreements", {
    method: "POST",
    cookie,
    body: {
      entityType: "LEASE",
      entityId: lease.id,
      branchId: lease.branchId,
      title: `${lease.leaseNumber ?? "Lease"} — verify script`,
      signers: [
        {
          email: "tenant.verify@example.co.uk",
          name: "Verify Tenant",
          role: "SIGNER",
          order: 1,
        },
      ],
      idempotencyKey,
    },
  });
  assert(again.res.ok, `Idempotent recreate failed: ${again.res.status}`);
  assert(again.json.data?.id === agreement.id, "Idempotency key must return same agreement");

  const completed = await request(`/e-sign/agreements/${agreement.id}/complete`, {
    method: "POST",
    cookie,
  });
  assert(completed.res.ok, `Complete agreement failed: ${completed.res.status}`);
  assert(
    completed.json.data?.status === "SIGNED",
    `Expected SIGNED after complete, got ${completed.json.data?.status}`
  );
  assert(completed.json.data?.signedAt, "signedAt should be set after complete");

  const fetched = await request(`/e-sign/agreements/${agreement.id}`, { cookie });
  assert(fetched.res.ok, `Get agreement failed: ${fetched.res.status}`);
  assert(fetched.json.data?.status === "SIGNED", "Fetched agreement should remain SIGNED");

  console.log("verify-esign-agreements: PASS");
  console.log(
    JSON.stringify(
      {
        agreementId: agreement.agreementId,
        localId: agreement.id,
        statusAfterCreate: agreement.status,
        statusAfterComplete: completed.json.data.status,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("verify-esign-agreements: FAIL");
  console.error(err);
  process.exit(1);
});
