import { describe, expect, it } from "vitest";
import { DocumentCategory, DocumentOwnerType } from "@prisma/client";
import {
  buildTotpOtpAuthUri,
  decryptSensitive,
  encryptSensitive,
  generateTotpCode,
  generateTotpSecret,
  hashPassword,
  verifyPassword,
  verifyTotpCode,
} from "@/server/utils/crypto";
import {
  assertBranchAccess,
  assertPermission,
  canAccessDocument,
  resolveScopedBranchIds,
} from "@/server/authorization/policy";
import { ForbiddenError } from "@/server/http/errors";
import { createPropertySchema } from "@/server/modules/properties/properties.service";
import { recordPaymentSchema } from "@/server/modules/finance/finance.service";
import { createDocumentMetadataSchema } from "@/server/modules/documents/documents.service";
import {
  computeComplianceStatus,
  createComplianceSchema,
  daysRemainingInLondon,
  isLondonComplianceReminderHour,
  updateComplianceSchema,
} from "@/server/modules/compliance/compliance.service";
import { ComplianceStatus } from "@prisma/client";
import type { AuthContext } from "@/server/auth/session";

function makeCtx(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    sessionId: "sess-1",
    userId: "user-1",
    companyId: "comp-1",
    email: "staff@premierproperties.co.uk",
    fullName: "Test Staff",
    avatarInitials: "TS",
    jobTitle: "Property Officer",
    role: "property_officer",
    roleLabel: "Property Officer",
    permissions: new Set(["properties:view", "properties:write", "files:view"]),
    allowedBranchIds: ["br-east"],
    isAllBranches: false,
    primaryBranchId: "br-east",
    primaryBranchName: "East London",
    mfaVerified: true,
    twoFactorEnabled: false,
    ip: "127.0.0.1",
    userAgent: "vitest",
    ...overrides,
  };
}

describe("Crypto, Passwords, Encryption & 2FA TOTP", () => {
  it("hashes and verifies passwords with scrypt", () => {
    const hash = hashPassword("PremierProps2026!");
    expect(hash.startsWith("scrypt:")).toBe(true);
    expect(verifyPassword("PremierProps2026!", hash)).toBe(true);
    expect(verifyPassword("WrongPassword", hash)).toBe(false);
  });

  it("encrypts and decrypts sensitive bank/2FA payloads with AES-256-GCM", () => {
    const secretPayload = JSON.stringify({ sortCode: "20-00-00", accountNumber: "12345678" });
    const encrypted = encryptSensitive(secretPayload);
    expect(encrypted).not.toContain("12345678");
    expect(decryptSensitive(encrypted)).toBe(secretPayload);
  });

  it("generates and verifies RFC 6238 TOTP codes for 2FA", () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, 1, now)).toBe(true);
    expect(verifyTotpCode(secret, "000000", 0, now + 90_000)).toBe(false);
    expect(buildTotpOtpAuthUri("eleanor@premierproperties.co.uk", secret)).toContain(
      "otpauth://totp/"
    );
  });
});

describe("RBAC, Branch Scoping & Document Confidentiality", () => {
  it("enforces server-side branch scoping and rejects cross-branch access", () => {
    const eastCtx = makeCtx({ allowedBranchIds: ["br-east"], isAllBranches: false });
    expect(resolveScopedBranchIds(eastCtx, undefined)).toEqual(["br-east"]);
    expect(resolveScopedBranchIds(eastCtx, "br-east")).toEqual(["br-east"]);
    expect(() => resolveScopedBranchIds(eastCtx, "br-north")).toThrow(ForbiddenError);
    expect(() => assertBranchAccess(eastCtx, "br-north")).toThrow(ForbiddenError);

    const directorCtx = makeCtx({
      role: "director",
      isAllBranches: true,
      allowedBranchIds: ["br-east", "br-north"],
    });
    expect(resolveScopedBranchIds(directorCtx, "all")).toBeNull();
    expect(resolveScopedBranchIds(directorCtx, "br-north")).toEqual(["br-north"]);
  });

  it("enforces permission checks", () => {
    const ctx = makeCtx();
    expect(() => assertPermission(ctx, "properties:view")).not.toThrow();
    expect(() => assertPermission(ctx, "finance:write")).toThrow(ForbiddenError);
  });

  it("enforces confidential document access and maintenance-only isolation", () => {
    const confidentialDoc = {
      branchId: "br-east",
      category: DocumentCategory.PASSPORT,
      ownerType: DocumentOwnerType.TENANT,
      isConfidential: true,
    };

    const propertyOfficer = makeCtx({ role: "property_officer" });
    const branchManager = makeCtx({ role: "branch_manager" });
    const complianceOfficer = makeCtx({ role: "compliance_officer" });
    const finance = makeCtx({ role: "finance_accountant" });
    const maintenance = makeCtx({ role: "maintenance_coordinator" });

    expect(canAccessDocument(propertyOfficer, confidentialDoc)).toBe(false);
    expect(canAccessDocument(branchManager, confidentialDoc)).toBe(true);
    expect(canAccessDocument(complianceOfficer, confidentialDoc)).toBe(true);
    expect(canAccessDocument(finance, confidentialDoc)).toBe(false);

    const repairPhoto = {
      branchId: "br-east",
      category: DocumentCategory.REPAIR_PHOTO,
      ownerType: DocumentOwnerType.MAINTENANCE_JOB,
      isConfidential: false,
    };
    const leaseDoc = {
      branchId: "br-east",
      category: DocumentCategory.LEASE_AGREEMENT,
      ownerType: DocumentOwnerType.PROPERTY,
      isConfidential: false,
    };
    expect(canAccessDocument(maintenance, repairPhoto)).toBe(true);
    expect(canAccessDocument(maintenance, leaseDoc)).toBe(false);
  });
});

describe("Zod DTO Validation", () => {
  it("validates property creation payloads", () => {
    const valid = createPropertySchema.parse({
      title: "31 Blewitts Cottages",
      addressLine1: "31 Blewitts Cottages, New Road",
      postcode: "RM13 8SL",
      branchId: "20000000-0000-4000-8000-000000000001",
      classification: "Council",
    });
    expect(valid.classification).toBe("Council");
    expect(() =>
      createPropertySchema.parse({ title: "A", addressLine1: "", postcode: "" })
    ).toThrow();
  });

  it("validates payment allocation payloads and rejects non-positive amounts", () => {
    const valid = recordPaymentSchema.parse({
      amount: 1200,
      allocations: [
        { invoiceId: "20000000-0000-4000-8000-000000000001", allocatedAmount: 1200 },
      ],
    });
    expect(valid.amount).toBe(1200);
    expect(() =>
      recordPaymentSchema.parse({
        amount: -50,
        allocations: [],
      })
    ).toThrow();
  });

  it("validates document category & size limits", () => {
    const doc = createDocumentMetadataSchema.parse({
      name: "tenant-passport.pdf",
      category: "Passport",
      branchId: "20000000-0000-4000-8000-000000000001",
      sizeBytes: 1024 * 500,
    });
    expect(doc.category).toBe("Passport");
  });

  it("computes compliance status windows from expiry date", () => {
    const now = new Date("2026-12-15T12:00:00.000Z");
    expect(computeComplianceStatus(null, now)).toBe(ComplianceStatus.MISSING);
    expect(computeComplianceStatus(new Date("2026-12-01"), now)).toBe(
      ComplianceStatus.EXPIRED
    );
    expect(computeComplianceStatus(new Date("2026-12-30"), now)).toBe(
      ComplianceStatus.EXPIRING_SOON
    );
    expect(computeComplianceStatus(new Date("2027-06-01"), now)).toBe(
      ComplianceStatus.VALID
    );
  });

  it("validates compliance create and update schemas", () => {
    const created = createComplianceSchema.parse({
      certificateType: "Gas Safety (CP12)",
      certificateNumber: "CP12-TEST-001",
      propertyId: "20000000-0000-4000-8000-000000000001",
      expiryDate: "2027-01-15",
    });
    expect(created.certificateType).toBe("Gas Safety (CP12)");
    const updated = updateComplianceSchema.parse({
      provider: "Boiler Safe Ltd",
      expiryDate: "2027-02-01",
    });
    expect(updated.provider).toBe("Boiler Safe Ltd");
    expect(() =>
      createComplianceSchema.parse({
        certificateType: "Unknown",
        certificateNumber: "X",
        propertyId: "bad",
      })
    ).toThrow();
  });

  it("computes London calendar-day remaining across GMT and BST", () => {
    const expiry = new Date("2026-03-30T00:00:00.000Z");
    const gmtMorning = new Date("2026-03-28T10:00:00.000Z");
    expect(daysRemainingInLondon(expiry, gmtMorning)).toBe(2);

    const bstMorning = new Date("2026-03-30T06:30:00.000Z");
    expect(daysRemainingInLondon(expiry, bstMorning)).toBe(0);

    const overdue = new Date("2026-04-01T12:00:00.000Z");
    expect(daysRemainingInLondon(expiry, overdue)).toBeLessThan(0);

    expect(isLondonComplianceReminderHour(new Date("2026-06-15T06:15:00.000Z"))).toBe(
      true
    );
    expect(isLondonComplianceReminderHour(new Date("2026-01-15T07:15:00.000Z"))).toBe(
      true
    );
    expect(isLondonComplianceReminderHour(new Date("2026-01-15T09:15:00.000Z"))).toBe(
      false
    );
  });
});
