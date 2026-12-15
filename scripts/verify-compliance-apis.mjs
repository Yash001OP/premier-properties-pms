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

  const types = await request("/compliance/types", { cookie });
  assert(types.res.ok, `List compliance types failed: ${types.res.status}`);
  assert(Array.isArray(types.json.data) && types.json.data.length >= 1, "Types empty");
  assert(
    types.json.data.every(
      (t) =>
        Array.isArray(t.reminderWindowsDays) && t.reminderWindowsDays.includes(30)
    ),
    "Types must expose reminder windows including 30"
  );

  const properties = await request("/properties", { cookie });
  assert(properties.res.ok, `List properties failed: ${properties.res.status}`);
  const property = properties.json.data?.[0];
  assert(property?.id, "No seeded property");

  const created = await request("/compliance", {
    method: "POST",
    cookie,
    body: {
      certificateType: "EICR Electrical",
      certificateNumber: `VERIFY-EICR-${Date.now()}`,
      propertyId: property.id,
      issuedDate: "2026-01-01",
      expiryDate: "2027-06-01",
      provider: "Verify Electricians Ltd",
      documentName: "verify-eicr.pdf",
    },
  });
  assert(
    created.res.status === 201 || created.res.ok,
    `Create compliance failed: ${created.res.status}`
  );
  const id = created.json.data?.id;
  assert(id, "Created compliance missing id");
  assert(created.json.data?.branchId, "Created compliance missing branchId");

  const patched = await request(`/compliance/${id}`, {
    method: "PATCH",
    cookie,
    body: {
      provider: "Verify Electricians Ltd (Updated)",
      expiryDate: "2027-07-01",
    },
  });
  assert(patched.res.ok, `PATCH compliance failed: ${patched.res.status}`);
  assert(
    patched.json.data?.provider === "Verify Electricians Ltd (Updated)",
    "Provider not updated"
  );

  const alias = await request(`/compliance-records/${id}`, { cookie });
  assert(alias.res.ok, `GET compliance-records/:id failed: ${alias.res.status}`);

  const inspections = await request("/inspections", {
    method: "POST",
    cookie,
    body: {
      type: "Periodic",
      propertyId: property.id,
      scheduledDate: "2026-12-22",
      summary: "Task 10 verify inspection",
      reportedIssues: [{ description: "Bathroom extractor noisy" }],
    },
  });
  assert(
    inspections.res.status === 201 || inspections.res.ok,
    `Create inspection failed: ${inspections.res.status}`
  );
  assert(inspections.json.data?.reference, "Inspection reference missing");

  console.log("verify-compliance-apis: PASS");
  console.log(
    JSON.stringify(
      {
        types: types.json.data.length,
        complianceId: id,
        inspectionRef: inspections.json.data.reference,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("verify-compliance-apis: FAIL");
  console.error(err);
  process.exit(1);
});
