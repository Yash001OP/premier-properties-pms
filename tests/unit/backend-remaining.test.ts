import { describe, expect, it, beforeEach } from "vitest";
import { MaintenanceStatus } from "@prisma/client";
import { ROLE_DEFINITIONS } from "@/config/permissions";
import { defineAbilityFor, abilityAllows } from "@/server/authorization/abilities";
import { requirePermission } from "@/server/authorization/policy";
import { ForbiddenError, RateLimitError } from "@/server/http/errors";
import {
  assertLeaseDateOrder,
  assertNoLeaseOverlap,
  leaseRangesOverlap,
} from "@/server/modules/tenants/lease-rules";
import { isValidMaintenanceTransition } from "@/server/modules/maintenance/status-transitions";
import { mapUnitDto } from "@/server/modules/units/units.service";
import { mapLandlordDto } from "@/server/modules/landlords/landlords.service";
import { recordAuditLog } from "@/server/audit/audit.service";
import {
  clearRateLimitStore,
  recordRateLimitFailure,
} from "@/server/utils/rate-limit";
import { MOCK_LANDLORDS } from "@/services/mock/data";
import { MOCK_UNITS } from "@/services/mock/data";
import type { AuthContext } from "@/server/auth/session";
import type { UserRole } from "@/types/entities";
import { UnitRoomType, UnitStatus, LandlordContractType, LandlordStatus } from "@prisma/client";

function ctxFor(role: UserRole): AuthContext {
  return {
    sessionId: "sess",
    userId: "user",
    companyId: "comp",
    email: `${role}@premierproperties.co.uk`,
    fullName: role,
    avatarInitials: "TS",
    jobTitle: role,
    role,
    roleLabel: role,
    permissions: new Set(ROLE_DEFINITIONS[role].permissions),
    allowedBranchIds: ["br-east"],
    isAllBranches: role === "director",
    primaryBranchId: "br-east",
    primaryBranchName: "East London",
    mfaVerified: true,
    twoFactorEnabled: true,
    ip: "127.0.0.1",
    userAgent: "vitest",
  };
}

describe("CASL abilities per role", () => {
  const cases: Array<{ role: UserRole; permission: string; allowed: boolean }> = [
    { role: "director", permission: "admin:write", allowed: true },
    { role: "branch_manager", permission: "properties:write", allowed: true },
    { role: "branch_manager", permission: "roles:write", allowed: false },
    { role: "finance_accountant", permission: "finance:write", allowed: true },
    { role: "finance_accountant", permission: "employees:write", allowed: false },
    { role: "property_officer", permission: "tenants:write", allowed: true },
    { role: "property_officer", permission: "finance:write", allowed: false },
    { role: "compliance_officer", permission: "compliance:write", allowed: true },
    { role: "compliance_officer", permission: "properties:write", allowed: false },
    { role: "maintenance_coordinator", permission: "maintenance:write", allowed: true },
    { role: "maintenance_coordinator", permission: "landlords:write", allowed: false },
    { role: "hr", permission: "employees:write", allowed: true },
    { role: "hr", permission: "properties:view", allowed: false },
  ];

  it.each(cases)("$role $permission => $allowed", ({ role, permission, allowed }) => {
    const ctx = ctxFor(role);
    expect(abilityAllows(ctx, permission)).toBe(allowed);
    if (allowed) {
      expect(() => requirePermission(ctx, permission)).not.toThrow();
    } else {
      expect(() => requirePermission(ctx, permission)).toThrow(ForbiddenError);
    }
    expect(defineAbilityFor(ctx)).toBeTruthy();
  });
});

describe("Maintenance status transitions", () => {
  it("allows documented transitions and rejects invalid ones", () => {
    expect(isValidMaintenanceTransition(MaintenanceStatus.OPEN, MaintenanceStatus.ASSIGNED)).toBe(true);
    expect(isValidMaintenanceTransition(MaintenanceStatus.COMPLETED, MaintenanceStatus.OPEN)).toBe(false);
    expect(isValidMaintenanceTransition(MaintenanceStatus.CANCELLED, MaintenanceStatus.COMPLETED)).toBe(false);
  });
});

describe("Lease date and overlap rules", () => {
  it("rejects end dates that are not after the start date", () => {
    expect(() => assertLeaseDateOrder("2026-01-01", "2026-01-01")).toThrow(/after the start date/);
    expect(() => assertLeaseDateOrder("2026-02-01", "2026-01-01")).toThrow(/after the start date/);
    expect(() => assertLeaseDateOrder("2026-01-01", "2027-01-01")).not.toThrow();
  });

  it("detects overlapping active leases on the same unit", () => {
    expect(
      leaseRangesOverlap(
        new Date("2026-01-01"),
        new Date("2026-06-01"),
        new Date("2026-05-01"),
        new Date("2026-12-01")
      )
    ).toBe(true);
    expect(() =>
      assertNoLeaseOverlap(
        {
          startDate: new Date("2026-05-01"),
          endDate: new Date("2026-12-01"),
          status: "ACTIVE",
        },
        [
          {
            id: "lease-1",
            startDate: new Date("2026-01-01"),
            endDate: new Date("2026-06-01"),
            status: "ACTIVE",
          },
        ]
      )
    ).toThrow(/overlap/);
  });
});

describe("Units and landlords DTO shape", () => {
  it("maps units to the same keys as the mock contract", () => {
    const dto = mapUnitDto({
      id: "unit-01",
      companyId: "comp",
      propertyId: "prop-001",
      branchId: "br-east",
      code: "U-001",
      unitNumber: "Unit 1",
      floor: "Ground",
      type: UnitRoomType.STUDIO,
      bedrooms: 0,
      bathrooms: 1,
      monthlyRent: 1250 as never,
      targetRent: 1250 as never,
      currentRent: 1250 as never,
      depositAmount: 1440 as never,
      voidSince: null,
      status: UnitStatus.OCCUPIED,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      property: { title: "12 High Street, London N1 3AB" } as never,
      branch: { name: "East London" } as never,
      leases: [
        {
          primaryTenantId: "ten-101",
          endDate: new Date("2027-02-28"),
          primaryTenant: { fullName: "John Smith" },
        },
      ] as never,
    });
    expect(Object.keys(dto).sort()).toEqual(Object.keys(MOCK_UNITS[0]).sort());
  });

  it("maps landlords to the same keys as the mock contract", () => {
    const dto = mapLandlordDto({
      id: "ll-01",
      companyId: "comp",
      branchId: "br-east",
      code: "LL-201",
      name: "Alistair Montgomery",
      companyName: "Montgomery Estates Ltd",
      email: "a.montgomery@example.co.uk",
      phone: "07700 920101",
      postalAddress: "",
      managementFeePercent: 10 as never,
      contractType: LandlordContractType.FULL_MANAGEMENT,
      contractStartDate: null,
      contractEndDate: new Date("2027-12-31"),
      monthlyPayoutEstimate: 10850 as never,
      payoutFrequency: "MONTHLY" as never,
      paidDuringVoids: false,
      bankDetailsEnc: null,
      status: LandlordStatus.ACTIVE,
      driveFolderId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      branch: { name: "East London" } as never,
      _count: { properties: 6 },
    });
    const mockKeys = Object.keys(MOCK_LANDLORDS[0]).sort();
    for (const key of mockKeys) {
      expect(dto).toHaveProperty(key);
    }
  });
});

describe("Audit writer and 2FA lockout", () => {
  beforeEach(() => {
    clearRateLimitStore();
  });

  it("serialises before and after JSON through the shared writer", async () => {
    const writes: unknown[] = [];
    const db = {
      auditLog: {
        create: async ({ data }: { data: unknown }) => {
          writes.push(data);
          return data;
        },
      },
    };
    await recordAuditLog(
      {
        companyId: "11111111-1111-1111-1111-111111111111",
        action: "lease.update",
        entityType: "Lease",
        entityId: "lease-1",
        beforeJson: { status: "ACTIVE" },
        afterJson: { status: "EXPIRED" },
      },
      db as never
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      beforeJson: { status: "ACTIVE" },
      afterJson: { status: "EXPIRED" },
    });
  });

  it("returns 429 after five bad 2FA codes", () => {
    for (let i = 0; i < 4; i += 1) {
      recordRateLimitFailure("mfa-fail:user", 5, 60_000);
    }
    expect(() => recordRateLimitFailure("mfa-fail:user", 5, 60_000)).toThrow(RateLimitError);
  });
});
