import { describe, expect, it } from "vitest";
import {
  assertCanApprovePayout,
  assertPayoutVersionMatch,
} from "@/server/modules/finance/payout-rules";
import {
  approvePayoutSchema,
  createExpenseSchema,
  createPayoutSchema,
  updateExpenseStatusSchema,
} from "@/server/modules/finance/finance.service";
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  ValidationError,
} from "@/server/http/errors";
import type { AuthContext } from "@/server/auth/session";

function makeCtx(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    sessionId: "sess-1",
    userId: "user-director",
    companyId: "comp-1",
    email: "eleanor.vance@premierproperties.co.uk",
    fullName: "Eleanor Vance",
    avatarInitials: "EV",
    jobTitle: "Managing Director",
    role: "director",
    roleLabel: "Director",
    permissions: new Set(["finance:view", "finance:write", "finance:approve_payouts"]),
    allowedBranchIds: ["br-east", "br-north"],
    isAllBranches: true,
    primaryBranchId: "br-east",
    primaryBranchName: "East London",
    mfaVerified: true,
    twoFactorEnabled: false,
    ip: "127.0.0.1",
    userAgent: "vitest",
    ...overrides,
  };
}

describe("Payout approval rules (SD#7 + optimistic concurrency)", () => {
  it("requires expectedVersion and returns conflict on stale version", () => {
    expect(() => assertPayoutVersionMatch(1, undefined)).toThrow(ValidationError);
    expect(() => assertPayoutVersionMatch(2, 1)).toThrow(ConflictError);
    expect(() => assertPayoutVersionMatch(3, 3)).not.toThrow();
  });

  it("allows director approve when preparer is different", () => {
    const director = makeCtx({ userId: "user-director" });
    expect(() => assertCanApprovePayout(director, "user-finance")).not.toThrow();
  });

  it("blocks dual-control self-approval", () => {
    const director = makeCtx({ userId: "user-director" });
    expect(() => assertCanApprovePayout(director, "user-director")).toThrow(BusinessRuleError);
  });

  it("blocks branch manager and finance from approving payouts", () => {
    const branchManager = makeCtx({
      userId: "user-bm",
      role: "branch_manager",
      permissions: new Set(["finance:view"]),
      isAllBranches: false,
    });
    const finance = makeCtx({
      userId: "user-finance",
      role: "finance_accountant",
      permissions: new Set(["finance:view", "finance:write"]),
      isAllBranches: true,
    });
    expect(() => assertCanApprovePayout(branchManager, "user-finance")).toThrow(ForbiddenError);
    expect(() => assertCanApprovePayout(finance, "user-other")).toThrow(ForbiddenError);
  });

  it("validates approve and create payout payloads", () => {
    expect(approvePayoutSchema.parse({ expectedVersion: 1 }).expectedVersion).toBe(1);
    expect(() => approvePayoutSchema.parse({})).toThrow();
    const payout = createPayoutSchema.parse({
      landlordId: "11111111-1111-4111-8111-111111111111",
      branchId: "22222222-2222-4222-8222-222222222222",
      period: "December 2026",
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      grossRent: 2000,
      managementFee: 200,
      maintenanceDeductions: 50,
      scheduledDate: "2026-12-28",
    });
    expect(payout.maintenanceDeductions).toBe(50);
  });
});

describe("Expense create/status schemas", () => {
  it("accepts property and maintenance job links", () => {
    const parsed = createExpenseSchema.parse({
      propertyId: "33333333-3333-4333-8333-333333333333",
      maintenanceJobId: "44444444-4444-4444-8444-444444444444",
      branchId: "22222222-2222-4222-8222-222222222222",
      category: "Maintenance",
      vendorName: "SN Boiler & Plumbing Services",
      date: "2026-12-02",
      amount: 165,
      rechargeableToLandlord: true,
      description: "Window hinge & restrictor repair",
    });
    expect(parsed.propertyId).toBe("33333333-3333-4333-8333-333333333333");
    expect(parsed.maintenanceJobId).toBe("44444444-4444-4444-8444-444444444444");
  });

  it("validates expense status updates", () => {
    expect(updateExpenseStatusSchema.parse({ status: "Approved" }).status).toBe("Approved");
    expect(() => updateExpenseStatusSchema.parse({ status: "Unknown" })).toThrow();
  });
});
