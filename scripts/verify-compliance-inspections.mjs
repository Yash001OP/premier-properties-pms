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
    "priya.patel@premierproperties.co.uk",
    "PremierProps2026!"
  );

  const list = await request("/compliance", { cookie });
  assert(list.res.ok, `List compliance failed: ${list.res.status}`);
  assert(Array.isArray(list.json.data), "Compliance list must be an array");

  const properties = await request("/properties", { cookie });
  assert(properties.res.ok, `List properties failed: ${properties.res.status}`);
  const property = properties.json.data?.[0];
  assert(property?.id, "No seeded property found");

  const created = await request("/compliance", {
    method: "POST",
    cookie,
    body: {
      certificateType: "Gas Safety (CP12)",
      certificateNumber: `VERIFY-GAS-${Date.now()}`,
      propertyId: property.id,
      issuedDate: "2026-01-15",
      expiryDate: "2027-01-14",
      provider: "Verify Script Gas Ltd",
      documentName: "verify-gas-safety.pdf",
    },
  });
  assert(created.res.status === 201 || created.res.ok, `Create compliance failed: ${created.res.status}`);
  assert(created.json.data?.id, "Created compliance missing id");
  assert(created.json.data?.propertyId === property.id, "Compliance must link to property");
  assert(created.json.data?.branchId, "Compliance DTO must include branchId");

  const inspections = await request("/inspections", { cookie });
  assert(inspections.res.ok, `List inspections failed: ${inspections.res.status}`);
  assert(Array.isArray(inspections.json.data), "Inspections list must be an array");

  const inspection = await request("/inspections", {
    method: "POST",
    cookie,
    body: {
      type: "Periodic",
      propertyId: property.id,
      unitCode: property.units?.[0]?.code ?? undefined,
      scheduledDate: "2026-12-20",
      tenantPresent: false,
      summary: "Verify script inspection",
      reportedIssues: [{ description: "Kitchen tap drip" }],
      findingsCount: 1,
    },
  });
  assert(
    inspection.res.status === 201 || inspection.res.ok,
    `Create inspection failed: ${inspection.res.status} ${JSON.stringify(inspection.json)}`
  );
  assert(inspection.json.data?.reference, "Inspection reference missing");
  assert(
    (inspection.json.data?.findingsCount ?? 0) >= 1,
    "Inspection findingsCount should reflect reportedIssues"
  );

  console.log("verify-compliance-inspections: PASS");
  console.log(
    JSON.stringify(
      {
        complianceId: created.json.data.id,
        inspectionRef: inspection.json.data.reference,
        findingsCount: inspection.json.data.findingsCount,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("verify-compliance-inspections: FAIL");
  console.error(err);
  process.exit(1);
});
