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

  const tenants = await request("/tenants", { cookie });
  const leases = await request("/leases", { cookie });
  const jobs = await request("/maintenance/jobs", { cookie });
  const contractors = await request("/contractors", { cookie });
  assert(tenants.res.ok && Array.isArray(tenants.json.data), "Tenants API failed");
  assert(leases.res.ok && Array.isArray(leases.json.data), "Leases API failed");
  assert(jobs.res.ok && Array.isArray(jobs.json.data), "Maintenance jobs API failed");
  assert(contractors.res.ok && Array.isArray(contractors.json.data), "Contractors API failed");
  assert(!tenants.json.data.some((row) => row.name === "John Smith"), "Mock tenant leaked into live list");

  const tenant = tenants.json.data[0];
  assert(tenant?.id, "No live tenant available");
  const detail = await request(`/tenants/${tenant.id}`, { cookie });
  assert(detail.res.ok, "Tenant detail API failed");

  console.log(
    JSON.stringify(
      {
        tenants: tenants.json.data.length,
        leases: leases.json.data.length,
        jobs: jobs.json.data.length,
        contractors: contractors.json.data.length,
        sampleTenant: tenant.name,
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
