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
  const directorCookie = await signIn(
    "eleanor.vance@premierproperties.co.uk",
    "PremierProps2026!"
  );
  const financeCookie = await signIn(
    "hannah.reid@premierproperties.co.uk",
    "PremierProps2026!"
  );
  const managerCookie = await signIn(
    "marcus.sterling@premierproperties.co.uk",
    "PremierProps2026!"
  );

  const list = await request("/landlord-payouts", { cookie: directorCookie });
  assert(list.res.ok, `List payouts failed: ${list.res.status}`);
  const payout = list.json.data?.[0];
  assert(payout?.id, "No seeded payout found");
  assert(typeof payout.version === "number", "Payout version missing from list DTO");

  const stale = await request(`/landlord-payouts/${payout.id}/approve`, {
    method: "POST",
    cookie: directorCookie,
    body: { expectedVersion: payout.version - 1 || 999 },
  });
  assert(stale.res.status === 409, `Expected 409 for stale version, got ${stale.res.status}`);

  const financeApprove = await request(`/landlord-payouts/${payout.id}/approve`, {
    method: "POST",
    cookie: financeCookie,
    body: { expectedVersion: payout.version },
  });
  assert(
    financeApprove.res.status === 403,
    `Finance must not approve payouts (SD#7), got ${financeApprove.res.status}`
  );

  const managerApprove = await request(`/landlord-payouts/${payout.id}/approve`, {
    method: "POST",
    cookie: managerCookie,
    body: { expectedVersion: payout.version },
  });
  assert(
    managerApprove.res.status === 403,
    `Branch manager must not approve payouts (SD#7), got ${managerApprove.res.status}`
  );

  const expenses = await request("/finance/expenses", { cookie: directorCookie });
  assert(expenses.res.ok, `List expenses failed: ${expenses.res.status}`);
  const expense = expenses.json.data?.[0];
  assert(expense, "No seeded expense found");
  assert(
    Object.prototype.hasOwnProperty.call(expense, "maintenanceJobId"),
    "Expense DTO missing maintenanceJobId"
  );

  const pending = await request("/finance/expenses", {
    method: "POST",
    cookie: financeCookie,
    body: {
      branchId: expense.branchId,
      propertyId: expense.propertyId || undefined,
      maintenanceJobId: expense.maintenanceJobId || undefined,
      category: "Maintenance",
      vendorName: "Verify Script Contractors",
      date: "2026-12-14",
      amount: 99.5,
      rechargeableToLandlord: true,
      description: "Automated verification expense linked to property/job",
    },
  });
  assert(pending.res.status === 201, `Create expense failed: ${pending.res.status}`);
  assert(pending.json.data?.status === "Pending Approval", "Created expense must be pending");
  assert(
    pending.json.data?.maintenanceJobId === (expense.maintenanceJobId ?? null) ||
      pending.json.data?.propertyId === expense.propertyId,
    "Created expense should preserve property/job linkage"
  );

  const approveExpense = await request(`/finance/expenses/${pending.json.data.id}/status`, {
    method: "PATCH",
    cookie: financeCookie,
    body: {
      status: "Approved",
      expectedUpdatedAt: pending.json.data.updatedAt,
    },
  });
  assert(approveExpense.res.ok, `Expense approve failed: ${approveExpense.res.status}`);

  if (payout.status === "Scheduled") {
    const approve = await request(`/landlord-payouts/${payout.id}/approve`, {
      method: "POST",
      cookie: directorCookie,
      body: { expectedVersion: payout.version },
    });
    assert(approve.res.ok, `Director approve failed: ${approve.res.status}`);
    assert(approve.json.data?.status === "Processing", "Approved payout should be Processing");
    assert(approve.json.data?.version === payout.version + 1, "Version must increment");
  }

  console.log("verify-payout-expenses: PASS");
}

main().catch((err) => {
  console.error("verify-payout-expenses: FAIL");
  console.error(err);
  process.exit(1);
});
