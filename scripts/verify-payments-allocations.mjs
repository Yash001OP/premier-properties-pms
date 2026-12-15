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
  assert(properties.res.ok, `List properties failed: ${properties.res.status}`);
  const property = properties.json.data?.[0];
  assert(property?.id, "No property");

  const invoice = await request("/invoices", {
    method: "POST",
    cookie,
    body: {
      propertyId: property.id,
      invoiceType: "RENT",
      payerType: "Tenant",
      payerName: "Verify Tenant",
      dueDate: "2026-12-31",
      paymentMethod: "Bank Transfer",
      items: [
        {
          description: "Task 16 rent",
          quantity: 1,
          unitPrice: 1000,
          taxRate: 0,
        },
      ],
    },
  });
  assert(
    invoice.res.status === 201 || invoice.res.ok,
    `Create invoice failed: ${invoice.res.status} ${JSON.stringify(invoice.json)}`
  );
  const invoiceId = invoice.json.data?.id;
  assert(invoiceId, "Invoice id missing");

  const fetched = await request(`/invoices/${invoiceId}`, { cookie });
  assert(fetched.res.ok, `GET invoice failed: ${fetched.res.status}`);
  assert(fetched.json.data?.amountDue === 1000, "amountDue should be 1000");

  const overAlloc = await request("/payments", {
    method: "POST",
    cookie,
    body: {
      amount: 100,
      payerName: "Verify Tenant",
      method: "Bank Transfer",
      allocations: [{ invoiceId, allocatedAmount: 500 }],
    },
  });
  assert(overAlloc.res.status === 422, `Expected 422 over-alloc, got ${overAlloc.res.status}`);

  const idempotencyKey = `verify-pay-${invoiceId}-${Date.now()}`;
  const paid = await request("/payments", {
    method: "POST",
    cookie,
    headers: { "idempotency-key": idempotencyKey },
    body: {
      amount: 400,
      payerName: "Verify Tenant",
      method: "Bank Transfer",
      allocations: [{ invoiceId, allocatedAmount: 400 }],
      idempotencyKey,
    },
  });
  assert(
    paid.res.status === 201 || paid.res.ok,
    `Record payment failed: ${paid.res.status} ${JSON.stringify(paid.json)}`
  );
  const paymentId = paid.json.data?.payment?.id;
  assert(paymentId, "Payment id missing");
  assert(paid.json.data?.idempotentReplay !== true, "First payment must not be replay");

  const replay = await request("/payments", {
    method: "POST",
    cookie,
    headers: { "idempotency-key": idempotencyKey },
    body: {
      amount: 400,
      payerName: "Verify Tenant",
      method: "Bank Transfer",
      allocations: [{ invoiceId, allocatedAmount: 400 }],
      idempotencyKey,
    },
  });
  assert(replay.res.ok, `Idempotent replay failed: ${replay.res.status}`);
  assert(
    replay.json.data?.payment?.id === paymentId,
    "Idempotent replay must return same payment"
  );
  assert(replay.json.data?.idempotentReplay === true, "Replay flag missing");

  const voidBlocked = await request(`/invoices/${invoiceId}/void`, {
    method: "POST",
    cookie,
  });
  assert(
    voidBlocked.res.status === 422,
    `Void with payments should 422, got ${voidBlocked.res.status}`
  );

  const reversed = await request(`/payments/${paymentId}/reverse`, {
    method: "POST",
    cookie,
  });
  assert(reversed.res.ok, `Reverse payment failed: ${reversed.res.status}`);
  assert(
    reversed.json.data?.payment?.status === "REVERSED",
    `Expected REVERSED, got ${reversed.json.data?.payment?.status}`
  );

  const after = await request(`/invoices/${invoiceId}`, { cookie });
  assert(after.res.ok, `GET invoice after reverse failed: ${after.res.status}`);
  assert(
    Number(after.json.data?.amountPaid) === 0,
    `amountPaid should be 0 after reverse, got ${after.json.data?.amountPaid}`
  );

  const voided = await request(`/invoices/${invoiceId}/void`, {
    method: "POST",
    cookie,
  });
  assert(voided.res.ok, `Void invoice failed: ${voided.res.status}`);

  console.log("verify-payments-allocations: PASS");
  console.log(
    JSON.stringify(
      {
        invoiceId,
        paymentId,
        overAllocStatus: overAlloc.res.status,
        voidAfterReverse: true,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("verify-payments-allocations: FAIL");
  console.error(err);
  process.exit(1);
});
