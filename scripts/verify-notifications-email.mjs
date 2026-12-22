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

  const before = await request("/notifications", { cookie });
  assert(before.res.ok, `List notifications failed: ${before.res.status}`);

  await request("/jobs/compliance-reminder?force=true", { method: "POST", cookie });

  const properties = await request("/properties", { cookie });
  const property = properties.json.data?.[0];
  assert(property?.id, "No property available for assignment email");

  const assigned = await request("/maintenance/jobs", {
    method: "POST",
    cookie,
    body: {
      title: "Verify assignment email",
      propertyId: property.id,
      assignedUserId: "30000000-0000-4000-8000-000000000001",
      description: "Notification wiring verification",
    },
  });
  assert(
    assigned.res.status === 201,
    `Create assigned maintenance job failed: ${assigned.res.status} ${JSON.stringify(assigned.json)}`
  );

  const processed = await request("/jobs/process?limit=20", { method: "POST", cookie });
  assert(processed.res.ok, `Process jobs failed: ${processed.res.status} ${JSON.stringify(processed.json)}`);
  assert(processed.json.data?.emails, "Process jobs missing emails result");
  assert(
    processed.json.data.emails.processed > 0,
    `Expected queued emails to process, got ${JSON.stringify(processed.json.data.emails)}`
  );

  const after = await request("/notifications", { cookie });
  assert(after.res.ok, `List notifications after process failed: ${after.res.status}`);
  assert(Array.isArray(after.json.data), "Notifications payload is not an array");
  assert(
    after.json.data.some((item) => String(item.title).includes("Maintenance job assigned")),
    "Assignment notification missing from centre"
  );

  if (after.json.data[0]?.id) {
    const marked = await request(`/notifications/${after.json.data[0].id}/read`, {
      method: "POST",
      cookie,
    });
    assert(marked.res.ok, `Mark read failed: ${marked.res.status}`);
  }

  console.log(
    "verify-notifications-email: PASS",
    `listed=${after.json.data.length}`,
    `emailsProcessed=${processed.json.data.emails.processed}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
