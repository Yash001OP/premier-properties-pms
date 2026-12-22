import { PrismaClient } from "@prisma/client";
import { generateTotpCode, getSetCookie, signInLive } from "./lib/live-auth.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const API = `${BASE}/api/v1`;
const PASSWORD = "PremierProps2026!";
const prisma = new PrismaClient();

async function request(path, { method = "GET", body, cookie, form } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(form ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const json = await res.json().catch(() => ({}));
  return { res, json };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function passwordSignIn(email, password) {
  const result = await request("/auth/sign-in", {
    method: "POST",
    body: { email, password },
  });
  assert(result.res.ok, `Password login failed for ${email}: ${JSON.stringify(result.json)}`);
  return {
    cookie: getSetCookie(result.res),
    data: result.json?.data ?? result.json,
  };
}

async function main() {
  const stamp = Date.now();

  const directorCookie = await signInLive({
    apiBase: API,
    email: "eleanor.vance@premierproperties.co.uk",
    password: PASSWORD,
    request,
  });

  const session = await request("/auth/session", { cookie: directorCookie });
  assert(session.res.ok, "Director session failed after 2FA");
  assert(session.json.data?.mfaVerified === true, "Director session is not MFA verified");

  const pendingDirector = await passwordSignIn(
    "eleanor.vance@premierproperties.co.uk",
    PASSWORD
  );
  assert(
    pendingDirector.data?.mfaRequired === true || pendingDirector.data?.mfaSetupRequired === true,
    "Director login did not require 2FA"
  );
  const blockedApp = await request("/properties", { cookie: pendingDirector.cookie });
  assert(
    blockedApp.res.status === 401,
    `Director without 2FA should be blocked from the app, got ${blockedApp.res.status}`
  );

  const financeCookie = await signInLive({
    apiBase: API,
    email: "hannah.reid@premierproperties.co.uk",
    password: PASSWORD,
    request,
  });
  const financeUsers = await request("/users", { cookie: financeCookie });
  assert(financeUsers.res.status === 403, `Finance /users should be 403, got ${financeUsers.res.status}`);

  const officerCookie = await signInLive({
    apiBase: API,
    email: "daniel.okafor@premierproperties.co.uk",
    password: PASSWORD,
    request,
  });
  const officerFinance = await request("/finance/rent-income", { cookie: officerCookie });
  assert(
    officerFinance.res.status === 403,
    `Property officer finance should be 403, got ${officerFinance.res.status}`
  );

  const branches = await request("/branches", { cookie: directorCookie });
  assert(branches.res.ok && branches.json.data?.length, "Branches list failed");
  const branchId = branches.json.data[0].id;

  const createdProperty = await request("/properties", {
    method: "POST",
    cookie: directorCookie,
    body: {
      title: `88 Remaining Task House ${stamp}`,
      addressLine1: "88 Remaining Task House",
      postcode: "E1 6AN",
      branchId,
      type: "House",
      bedrooms: 3,
      bathrooms: 2,
      monthlyRentTarget: 2100,
      units: [
        {
          unitNumber: "Whole Property",
          monthlyRent: 2100,
          bedrooms: 3,
          bathrooms: 2,
          type: "Whole House",
        },
      ],
    },
  });
  assert(createdProperty.res.status === 201, `Property create failed: ${JSON.stringify(createdProperty.json)}`);
  const propertyId = createdProperty.json.data.id;
  const propertyRow = await prisma.property.findUnique({ where: { id: propertyId } });
  assert(propertyRow?.driveFolderId, "Property folder tree was not created");

  const units = await request(`/units?propertyId=${propertyId}`, { cookie: directorCookie });
  assert(units.res.ok && units.json.data.length >= 1, "Property units were not created in the same flow");
  const unitKeys = Object.keys(units.json.data[0]);
  assert(unitKeys.includes("unitNumber") && unitKeys.includes("monthlyRent"), "Unit DTO shape mismatch");
  const unitId = units.json.data[0].id;

  const landlords = await request("/landlords", { cookie: directorCookie });
  assert(landlords.res.ok && Array.isArray(landlords.json.data), "Landlords list failed");
  if (landlords.json.data[0]) {
    assert("managementFeePercent" in landlords.json.data[0], "Landlord DTO missing managementFeePercent");
  }

  const createdLandlord = await request("/landlords", {
    method: "POST",
    cookie: directorCookie,
    body: {
      name: `Folder Landlord ${stamp}`,
      email: `landlord.${stamp}@example.co.uk`,
      phone: "07700900111",
      branchId,
      contractEndDate: "2027-12-31",
    },
  });
  assert(createdLandlord.res.status === 201, `Landlord create failed: ${JSON.stringify(createdLandlord.json)}`);
  const landlordRow = await prisma.landlord.findUnique({ where: { id: createdLandlord.json.data.id } });
  assert(landlordRow?.driveFolderId, "Landlord folder tree was not created");

  const createdTenant = await request("/tenants", {
    method: "POST",
    cookie: directorCookie,
    body: {
      name: `Folder Tenant ${stamp}`,
      email: `tenant.${stamp}@example.co.uk`,
      phone: "07700900222",
      branchId,
      propertyId,
    },
  });
  assert(createdTenant.res.status === 201, `Tenant create failed: ${JSON.stringify(createdTenant.json)}`);
  const tenantRow = await prisma.tenant.findUnique({ where: { id: createdTenant.json.data.id } });
  assert(tenantRow?.driveFolderId, "Tenant folder tree was not created");

  const form = new FormData();
  form.append("file", new Blob(["%PDF-1.4 remaining-task"], { type: "application/pdf" }), "remaining.pdf");
  form.append("propertyId", propertyId);
  form.append("ownerId", propertyId);
  form.append("entityType", "Property");
  form.append("branchId", branchId);
  form.append("category", "Lease Agreement");
  form.append("name", "remaining.pdf");
  const uploaded = await request("/files", {
    method: "POST",
    cookie: directorCookie,
    form,
  });
  assert(uploaded.res.status === 201, `File upload failed: ${JSON.stringify(uploaded.json)}`);
  const documentId = uploaded.json.data.id;
  const opened = await request(`/documents/${documentId}/open`, { cookie: directorCookie });
  assert(opened.res.ok, `Document open failed: ${JSON.stringify(opened.json)}`);
  const officerOpen = await request(`/documents/${documentId}/open`, { cookie: officerCookie });
  assert(
    officerOpen.res.status === 403 || officerOpen.res.status === 404 || officerOpen.res.ok,
    `Document open access check returned ${officerOpen.res.status}`
  );

  const badLease = await request("/leases", {
    method: "POST",
    cookie: directorCookie,
    body: {
      propertyId,
      unitId,
      tenantId: createdTenant.json.data.id,
      startDate: "2027-06-01",
      endDate: "2027-01-01",
      monthlyRent: 2100,
      depositAmount: 2100,
    },
  });
  assert(badLease.res.status === 422, `Invalid lease dates should 422, got ${badLease.res.status}`);

  const lease = await request("/leases", {
    method: "POST",
    cookie: directorCookie,
    body: {
      propertyId,
      unitId,
      tenantId: createdTenant.json.data.id,
      startDate: "2027-01-01",
      endDate: "2027-12-31",
      monthlyRent: 2100.55,
      depositAmount: 2100.55,
    },
  });
  assert(lease.res.status === 201, `Valid lease create failed: ${JSON.stringify(lease.json)}`);

  const overlap = await request("/leases", {
    method: "POST",
    cookie: directorCookie,
    body: {
      propertyId,
      unitId,
      tenantName: `Overlap Tenant ${stamp}`,
      startDate: "2027-06-01",
      endDate: "2028-01-01",
      monthlyRent: 2100,
      depositAmount: 2100,
    },
  });
  assert(overlap.res.status === 422, `Overlapping lease should 422, got ${overlap.res.status}`);

  const archiveBlocked = await request(`/properties/${propertyId}`, {
    method: "DELETE",
    cookie: directorCookie,
  });
  assert(archiveBlocked.res.status === 422, `Archive of linked property should 422, got ${archiveBlocked.res.status}`);

  const vacantProperty = await request("/properties", {
    method: "POST",
    cookie: directorCookie,
    body: {
      title: `Vacant Archive House ${stamp}`,
      addressLine1: "89 Remaining Task House",
      postcode: "E1 6AN",
      branchId,
      type: "House",
      bedrooms: 2,
      bathrooms: 1,
      monthlyRentTarget: 1500,
    },
  });
  assert(vacantProperty.res.status === 201, `Vacant property create failed: ${JSON.stringify(vacantProperty.json)}`);
  const archived = await request(`/properties/${vacantProperty.json.data.id}`, {
    method: "DELETE",
    cookie: directorCookie,
  });
  assert(archived.res.status === 200, `Archive of unlinked property failed: ${JSON.stringify(archived.json)}`);

  const job = await request("/maintenance-jobs", {
    method: "POST",
    cookie: directorCookie,
    body: {
      title: `Remaining job ${stamp}`,
      propertyId,
      branchId,
      description: "Transition check",
    },
  });
  assert(job.res.status === 201, `Maintenance job create failed: ${JSON.stringify(job.json)}`);
  const jobId = job.json.data.id;
  const completed = await request(`/maintenance/jobs/${jobId}/status`, {
    method: "PATCH",
    cookie: directorCookie,
    body: { status: "Completed" },
  });
  assert(completed.res.ok, `Completing job failed: ${JSON.stringify(completed.json)}`);
  const invalid = await request(`/maintenance/jobs/${jobId}/status`, {
    method: "PATCH",
    cookie: directorCookie,
    body: { status: "Open" },
  });
  assert(invalid.res.status === 422, `Invalid maintenance transition should 422, got ${invalid.res.status}`);

  const update = await request(`/maintenance-jobs/${jobId}/updates`, {
    method: "POST",
    cookie: directorCookie,
    body: { content: "Append-only update" },
  });
  assert(update.res.status === 201, `Maintenance update failed: ${JSON.stringify(update.json)}`);
  const updates = await request(`/maintenance-jobs/${jobId}/updates`, { cookie: directorCookie });
  assert(updates.res.ok && updates.json.data.length >= 1, "Maintenance updates list failed");

  const contractors = await request("/contractors", { cookie: directorCookie });
  assert(contractors.res.ok && Array.isArray(contractors.json.data), "Contractors list failed");

  const staffEmail = `staff.${stamp}@premierproperties.co.uk`;
  const createdStaff = await request("/users", {
    method: "POST",
    cookie: directorCookie,
    body: {
      name: "Temp Officer",
      email: staffEmail,
      phone: "07700900333",
      role: "property_officer",
      jobTitle: "Property Officer",
      branchId,
      status: "Active",
      password: PASSWORD,
    },
  });
  assert(createdStaff.res.status === 201, `Staff create failed: ${JSON.stringify(createdStaff.json)}`);
  const staffId = createdStaff.json.data.id;
  const staffLogin = await passwordSignIn(staffEmail, PASSWORD);
  const roleChange = await request(`/users/${staffId}`, {
    method: "PATCH",
    cookie: directorCookie,
    body: { role: "maintenance_coordinator" },
  });
  assert(roleChange.res.ok, `Role change failed: ${JSON.stringify(roleChange.json)}`);
  const deactivated = await request(`/users/${staffId}`, {
    method: "PATCH",
    cookie: directorCookie,
    body: { status: "Suspended" },
  });
  assert(deactivated.res.ok, `Deactivate failed: ${JSON.stringify(deactivated.json)}`);
  const staffAfter = await request("/properties", { cookie: staffLogin.cookie });
  assert(staffAfter.res.status === 401, `Deactivated session should be revoked, got ${staffAfter.res.status}`);

  const lockoutEmail = `finance.lockout.${stamp}@premierproperties.co.uk`;
  const createdFinance = await request("/users", {
    method: "POST",
    cookie: directorCookie,
    body: {
      name: "Temp Finance",
      email: lockoutEmail,
      phone: "07700900444",
      role: "finance_accountant",
      jobTitle: "Finance Accountant",
      branchId,
      status: "Active",
      password: PASSWORD,
    },
  });
  assert(createdFinance.res.status === 201, `Finance user create failed: ${JSON.stringify(createdFinance.json)}`);
  const financePending = await passwordSignIn(lockoutEmail, PASSWORD);
  assert(financePending.data?.mfaSetupRequired === true, "Finance login did not require 2FA setup");
  const financeApp = await request("/finance/rent-income", { cookie: financePending.cookie });
  assert(financeApp.res.status === 401, `Finance without 2FA should be blocked, got ${financeApp.res.status}`);
  const setup = await request("/auth/2fa", { cookie: financePending.cookie });
  assert(setup.res.ok, `Finance 2FA setup failed: ${JSON.stringify(setup.json)}`);
  const secret = setup.json?.data?.secret ?? setup.json?.secret;
  const confirm = await request("/auth/2fa?action=confirm", {
    method: "POST",
    cookie: financePending.cookie,
    body: { code: generateTotpCode(secret) },
  });
  assert(confirm.res.ok, `Finance 2FA confirm failed: ${JSON.stringify(confirm.json)}`);

  const lockoutLogin = await passwordSignIn(lockoutEmail, PASSWORD);
  assert(lockoutLogin.data?.mfaRequired === true, "Finance login after setup did not require 2FA");
  for (let i = 0; i < 5; i += 1) {
    const bad = await request("/auth/2fa?action=verify", {
      method: "POST",
      cookie: lockoutLogin.cookie,
      body: { code: "000000" },
    });
    if (i < 4) {
      assert(bad.res.status === 401, `Bad 2FA code ${i + 1} should 401, got ${bad.res.status}`);
    } else {
      assert(bad.res.status === 429, `Fifth bad 2FA code should 429, got ${bad.res.status}`);
    }
  }

  const audit = await request("/audit-logs?page=1&pageSize=50", { cookie: directorCookie });
  assert(audit.res.ok, "Audit log list failed");
  const rows = audit.json.data ?? [];
  assert(
    rows.some((row) => row.beforeJson || row.afterJson),
    "Audit writer did not persist before/after JSON"
  );
  assert(
    rows.some((row) => row.action === "auth.2fa_failed"),
    "2FA failure events were not audited"
  );
  assert(
    rows.some((row) => row.action === "employee.role_change"),
    "Role changes were not audited"
  );

  console.log(
    JSON.stringify(
      {
        propertyId,
        units: units.json.data.length,
        financeForbidden: financeUsers.res.status,
        officerForbidden: officerFinance.res.status,
        archiveBlocked: archiveBlocked.res.status,
        vacantArchive: archived.res.status,
        leaseDateStatus: badLease.res.status,
        overlapStatus: overlap.res.status,
        invalidMaintenance: invalid.res.status,
        driveFolderId: propertyRow.driveFolderId,
      },
      null,
      2
    )
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
