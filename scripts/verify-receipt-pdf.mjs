const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const API = `${BASE}/api/v1`;

async function request(path, { method = "GET", body, cookie, headers = {} } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...headers,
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

  const properties = await request("/properties", { cookie });
  assert(properties.res.ok, "List properties failed");
  const property = properties.json.data?.[0];
  assert(property?.id, "No property");

  const invoice = await request("/invoices", {
    method: "POST",
    cookie,
    body: {
      propertyId: property.id,
      invoiceType: "RENT",
      payerType: "Tenant",
      payerName: "Receipt Verify Tenant",
      dueDate: "2026-12-31",
      paymentMethod: "Bank Transfer",
      items: [{ description: "Receipt job rent", quantity: 1, unitPrice: 250, taxRate: 0 }],
    },
  });
  assert(invoice.res.ok || invoice.res.status === 201, "Create invoice failed");
  const invoiceId = invoice.json.data.id;

  const paid = await request("/payments", {
    method: "POST",
    cookie,
    body: {
      amount: 250,
      payerName: "Receipt Verify Tenant",
      method: "Bank Transfer",
      allocations: [{ invoiceId, allocatedAmount: 250 }],
      idempotencyKey: `receipt-verify-${invoiceId}`,
    },
  });
  assert(paid.res.ok || paid.res.status === 201, `Payment failed: ${paid.res.status}`);
  const paymentId = paid.json.data?.payment?.id;
  assert(paymentId, "payment id missing");

  const processed = await request("/jobs/process", { method: "POST", cookie });
  assert(processed.res.ok, `Process jobs failed: ${processed.res.status}`);
  assert(processed.json.data?.processed >= 1, "Expected at least one RECEIPT_PDF job");
  const first = processed.json.data.results?.[0];
  assert(first?.documentId, "Receipt documentId missing");
  assert(first?.providerFileId, "providerFileId missing");

  console.log("verify-receipt-pdf: PASS");
  console.log(JSON.stringify({ paymentId, ...first }, null, 2));
}

main().catch((err) => {
  console.error("verify-receipt-pdf: FAIL");
  console.error(err);
  process.exit(1);
});
