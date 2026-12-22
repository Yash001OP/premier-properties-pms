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

  const properties = await request("/properties", { cookie });
  assert(properties.res.ok, `List properties failed: ${properties.res.status}`);
  const property = properties.json.data?.[0];
  assert(property?.id && property.addressLine1, "Property list missing address fields");

  const detail = await request(`/properties/${property.id}`, { cookie });
  assert(detail.res.ok, `Get property failed: ${detail.res.status}`);
  assert(detail.json.data?.id === property.id, "Property detail mismatch");

  const units = await request(`/units?propertyId=${property.id}`, { cookie });
  assert(units.res.ok, `List units failed: ${units.res.status}`);
  if (units.json.data?.[0]?.id) {
    const unit = await request(`/units/${units.json.data[0].id}`, { cookie });
    assert(unit.res.ok, `Get unit failed: ${unit.res.status}`);
  }

  const landlords = await request("/landlords", { cookie });
  assert(landlords.res.ok, `List landlords failed: ${landlords.res.status}`);
  const landlord = landlords.json.data?.[0];
  assert(landlord?.id, "No landlord found");
  const landlordDetail = await request(`/landlords/${landlord.id}`, { cookie });
  assert(landlordDetail.res.ok, `Get landlord failed: ${landlordDetail.res.status}`);
  assert(landlordDetail.json.data?.id === landlord.id, "Landlord detail mismatch");

  console.log("verify-property-landlord-wiring: PASS", property.id, landlord.id);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
