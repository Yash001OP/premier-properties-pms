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

  const queued = await request("/exports", {
    method: "POST",
    cookie,
    body: { reportType: "portfolio_occupancy", format: "CSV" },
  });
  assert(queued.res.status === 202, `Expected 202, got ${queued.res.status} ${JSON.stringify(queued.json)}`);
  const jobId = queued.json.data?.jobId;
  assert(jobId, "Export response missing jobId");

  await request("/jobs/process?limit=10", { method: "POST", cookie });

  let status = null;
  for (let i = 0; i < 10; i += 1) {
    const current = await request(`/exports/${jobId}`, { cookie });
    status = current.json.data;
    if (status?.status === "COMPLETED" || status?.status === "FAILED") break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert(status?.status === "COMPLETED", `Export job did not complete: ${JSON.stringify(status)}`);
  assert(status.result?.folderPath === "Reports/Exports", "Export was not stored under Reports/Exports");

  const download = await fetch(`${API}/exports/${jobId}/download`, { headers: { cookie } });
  assert(download.ok, `Export download failed: ${download.status}`);
  const csv = await download.text();
  assert(csv.includes("title") || csv.includes("code"), "CSV export missing expected headers");

  const queues = await request("/admin/queues", { cookie });
  assert(queues.res.ok, `Queue status failed: ${queues.res.status}`);

  console.log(JSON.stringify({ jobId, status: status.status, redis: queues.json.data?.redis }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
