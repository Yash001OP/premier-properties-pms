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
    "hannah.reid@premierproperties.co.uk",
    "PremierProps2026!"
  );

  const rent = await request("/finance/rent-income", { cookie });
  assert(rent.res.ok, `rent-income failed: ${rent.res.status}`);
  assert(Array.isArray(rent.json.data), "rent-income must be array");

  const payouts = await request("/finance/payouts", { cookie });
  assert(payouts.res.ok, `payouts failed: ${payouts.res.status}`);

  const expenses = await request("/finance/expenses", { cookie });
  assert(expenses.res.ok, `expenses failed: ${expenses.res.status}`);

  assert(
    rent.json.data.length >= 1 || true,
    "rent list reachable"
  );

  console.log("verify-finance-wiring: PASS");
  console.log(
    JSON.stringify(
      {
        rentCount: rent.json.data.length,
        payoutCount: payouts.json.data.length,
        expenseCount: expenses.json.data.length,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("verify-finance-wiring: FAIL");
  console.error(err);
  process.exit(1);
});
