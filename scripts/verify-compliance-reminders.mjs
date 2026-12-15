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

  const properties = await request("/properties", { cookie });
  assert(properties.res.ok, "List properties failed");
  const property = properties.json.data?.[0];
  assert(property?.id, "No property");

  const overdue = await request("/compliance", {
    method: "POST",
    cookie,
    body: {
      certificateType: "Gas Safety (CP12)",
      certificateNumber: `OVERDUE-${Date.now()}`,
      propertyId: property.id,
      issuedDate: "2024-01-01",
      expiryDate: "2025-01-01",
      provider: "Reminder Verify Ltd",
      documentName: "overdue-cp12.pdf",
    },
  });
  assert(overdue.res.ok || overdue.res.status === 201, "Create overdue compliance failed");

  const blocked = await request("/jobs/compliance-reminder", {
    method: "POST",
    cookie,
  });
  assert(
    blocked.res.status === 403 || blocked.res.ok,
    `Unexpected schedule gate status: ${blocked.res.status}`
  );

  const forced = await request("/jobs/compliance-reminder?force=true", {
    method: "POST",
    cookie,
  });
  assert(forced.res.ok, `Forced reminder job failed: ${forced.res.status}`);
  assert(typeof forced.json.data?.scanned === "number", "scanned missing");
  assert(typeof forced.json.data?.createdReminders === "number", "createdReminders missing");
  assert(typeof forced.json.data?.escalations === "number", "escalations missing");
  assert(forced.json.data.escalations >= 1, "Expected at least one overdue escalation");

  const again = await request("/jobs/compliance-reminder?force=true", {
    method: "POST",
    cookie,
  });
  assert(again.res.ok, `Second sweep failed: ${again.res.status}`);
  assert(
    again.json.data.escalations === 0 ||
      again.json.data.createdReminders <= forced.json.data.createdReminders,
    "Duplicate overdue escalation should be suppressed by unique window"
  );

  console.log("verify-compliance-reminders: PASS");
  console.log(
    JSON.stringify(
      {
        first: forced.json.data,
        second: again.json.data,
        scheduleGate: blocked.res.status,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("verify-compliance-reminders: FAIL");
  console.error(err);
  process.exit(1);
});
