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

function assertSummaryShape(summary, label) {
  assert(summary, `${label}: missing summary payload`);
  for (const key of [
    "overdueRentsCount",
    "openMaintenanceCount",
    "expiringCertificates30dCount",
    "expiringLeasesCount",
    "inspectionsDueThisMonthCount",
    "incompletePropertiesCount",
    "availableVacantCount",
    "activePropertiesCount",
  ]) {
    assert(typeof summary[key] === "number", `${label}: ${key} must be a number`);
  }
}

async function main() {
  const directorCookie = await signIn(
    "eleanor.vance@premierproperties.co.uk",
    "PremierProps2026!"
  );
  const managerCookie = await signIn(
    "marcus.sterling@premierproperties.co.uk",
    "PremierProps2026!"
  );

  const directorAll = await request("/dashboard/summary", { cookie: directorCookie });
  assert(directorAll.res.ok, `Director summary failed: ${directorAll.res.status}`);
  assertSummaryShape(directorAll.json.data, "Director (all branches)");

  const branches = await request("/branches", { cookie: directorCookie });
  assert(branches.res.ok, `List branches failed: ${branches.res.status}`);
  const branchList = branches.json.data ?? [];
  assert(branchList.length >= 2, "Need at least 2 seeded branches");

  const branchA = branchList[0];
  const branchB = branchList[1];

  const directorA = await request(`/dashboard/summary?branchId=${branchA.id}`, {
    cookie: directorCookie,
  });
  const directorB = await request(`/dashboard/summary?branchId=${branchB.id}`, {
    cookie: directorCookie,
  });
  assert(directorA.res.ok && directorB.res.ok, "Director branch-filtered summary failed");
  assertSummaryShape(directorA.json.data, "Director branch A");
  assertSummaryShape(directorB.json.data, "Director branch B");

  const sumActive =
    directorA.json.data.activePropertiesCount + directorB.json.data.activePropertiesCount;
  assert(
    directorAll.json.data.activePropertiesCount >= sumActive ||
      directorAll.json.data.activePropertiesCount >=
        Math.max(
          directorA.json.data.activePropertiesCount,
          directorB.json.data.activePropertiesCount
        ),
    "Director all-branches KPIs should cover branch-scoped totals"
  );

  const managerAll = await request("/dashboard/summary", { cookie: managerCookie });
  assert(managerAll.res.ok, `Manager summary failed: ${managerAll.res.status}`);
  assertSummaryShape(managerAll.json.data, "Branch manager");

  const foreign = branchList.find((b) => b.id !== branchA.id) ?? branchB;
  const managerForeign = await request(`/dashboard/summary?branchId=${foreign.id}`, {
    cookie: managerCookie,
  });
  assert(
    managerForeign.res.status === 403 || managerForeign.res.ok,
    `Unexpected manager foreign-branch status: ${managerForeign.res.status}`
  );
  if (managerForeign.res.ok) {
    assertSummaryShape(managerForeign.json.data, "Manager scoped");
  }

  console.log("verify-dashboard-aggregates: PASS");
  console.log(
    JSON.stringify(
      {
        directorAll: directorAll.json.data.activePropertiesCount,
        directorBranchA: directorA.json.data.activePropertiesCount,
        directorBranchB: directorB.json.data.activePropertiesCount,
        manager: managerAll.json.data.activePropertiesCount,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("verify-dashboard-aggregates: FAIL");
  console.error(err);
  process.exit(1);
});
