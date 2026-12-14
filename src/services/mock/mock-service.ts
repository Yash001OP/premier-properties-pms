import {
  MOCK_BRANCHES,
  MOCK_COMPLIANCE,
  MOCK_CONTRACTORS,
  MOCK_EMPLOYEES,
  MOCK_EXPENSES,
  MOCK_FILES,
  MOCK_INSPECTIONS,
  MOCK_KEYS,
  MOCK_LANDLORD_PAYOUTS,
  MOCK_LANDLORDS,
  MOCK_LEASES,
  MOCK_MAINTENANCE_JOBS,
  MOCK_NOTIFICATIONS,
  MOCK_PROPERTIES,
  MOCK_RENT_INCOME,
  MOCK_SETTINGS,
  MOCK_TENANTS,
  MOCK_UNITS,
  MOCK_USERS,
} from "@/services/mock/data";
import type {
  AuthUser,
  Branch,
  ComplianceItem,
  Contractor,
  DashboardSummary,
  DocumentFile,
  Employee,
  ExpenseRecord,
  Inspection,
  KeyRecord,
  Landlord,
  LandlordPayout,
  LeaseRecord,
  MaintenanceJob,
  NotificationItem,
  Property,
  RentIncomeRecord,
  SystemSettings,
  Tenant,
  Unit,
} from "@/types/entities";

/**
 * Isolated in-memory mock data adapter for frontend development.
 * Changes stay in browser memory only and reset on reload.
 * Replace by setting NEXT_PUBLIC_USE_MOCK_DATA=false when backend APIs are ready.
 */
const delay = (ms = 140) => new Promise((resolve) => setTimeout(resolve, ms));

const state = {
  branches: [...MOCK_BRANCHES],
  employees: [...MOCK_EMPLOYEES],
  properties: [...MOCK_PROPERTIES],
  units: [...MOCK_UNITS],
  tenants: [...MOCK_TENANTS],
  leases: [...MOCK_LEASES],
  landlords: [...MOCK_LANDLORDS],
  maintenanceJobs: [...MOCK_MAINTENANCE_JOBS],
  inspections: [...MOCK_INSPECTIONS],
  keys: [...MOCK_KEYS],
  compliance: [...MOCK_COMPLIANCE],
  rentIncome: [...MOCK_RENT_INCOME],
  payouts: [...MOCK_LANDLORD_PAYOUTS],
  expenses: [...MOCK_EXPENSES],
  contractors: [...MOCK_CONTRACTORS],
  files: [...MOCK_FILES],
  notifications: [...MOCK_NOTIFICATIONS],
  settings: { ...MOCK_SETTINGS },
};

function filterByBranch<T extends { branchId: string }>(items: T[], branchId?: string): T[] {
  if (!branchId || branchId === "all") return [...items];
  return items.filter((item) => item.branchId === branchId || item.branchId === "all");
}

export const mockAdapter = {
  dashboard: {
    async getSummary(branchId?: string): Promise<DashboardSummary> {
      await delay(100);
      if (branchId === "br-east") {
        return {
          overdueRentsCount: 2,
          openMaintenanceCount: 2,
          expiringCertificates30dCount: 2,
          expiringLeasesCount: 1,
          inspectionsDueThisMonthCount: 2,
          incompletePropertiesCount: 2,
          availableVacantCount: 5,
          activePropertiesCount: 64,
          unavailablePropertiesCount: 4,
          councilPlacementsCount: 41,
          privateTenanciesCount: 33,
        };
      }
      if (branchId === "br-north") {
        return {
          overdueRentsCount: 2,
          openMaintenanceCount: 1,
          expiringCertificates30dCount: 1,
          expiringLeasesCount: 1,
          inspectionsDueThisMonthCount: 0,
          incompletePropertiesCount: 2,
          availableVacantCount: 4,
          activePropertiesCount: 47,
          unavailablePropertiesCount: 2,
          councilPlacementsCount: 29,
          privateTenanciesCount: 24,
        };
      }
      if (branchId === "br-essex") {
        return {
          overdueRentsCount: 1,
          openMaintenanceCount: 0,
          expiringCertificates30dCount: 1,
          expiringLeasesCount: 0,
          inspectionsDueThisMonthCount: 1,
          incompletePropertiesCount: 2,
          availableVacantCount: 3,
          activePropertiesCount: 35,
          unavailablePropertiesCount: 2,
          councilPlacementsCount: 28,
          privateTenanciesCount: 17,
        };
      }
      return {
        overdueRentsCount: 5,
        openMaintenanceCount: 3,
        expiringCertificates30dCount: 4,
        expiringLeasesCount: 2,
        inspectionsDueThisMonthCount: 3,
        incompletePropertiesCount: 6,
        availableVacantCount: 12,
        activePropertiesCount: 146,
        unavailablePropertiesCount: 8,
        councilPlacementsCount: 98,
        privateTenanciesCount: 74,
      };
    },
  },

  auth: {
    async signIn(email: string, password: string): Promise<{ user: AuthUser; mockMode: true }> {
      await delay(300);
      if (!email.trim() || password.length < 4) {
        throw new Error("Please enter a valid email and password (at least 4 characters).");
      }
      const matched =
        MOCK_USERS.find((u) => u.email.toLowerCase() === email.trim().toLowerCase()) ??
        MOCK_USERS[0];
      return { user: { ...matched }, mockMode: true };
    },
    async getDemoUsers(): Promise<AuthUser[]> {
      await delay(60);
      return [...MOCK_USERS];
    },
  },

  properties: {
    async list(branchId?: string): Promise<Property[]> {
      await delay();
      return filterByBranch(state.properties, branchId);
    },
    async getById(id: string): Promise<Property | null> {
      await delay(100);
      return state.properties.find((p) => p.id === id) ?? null;
    },
    async create(input: Omit<Property, "id" | "code" | "propertyIdNumber" | "createdAt" | "updatedAt">): Promise<Property> {
      await delay(180);
      const nextNum = state.properties.length + 1;
      const created: Property = {
        ...input,
        id: `prop-${String(nextNum).padStart(3, "0")}`,
        code: `P${String(nextNum).padStart(3, "0")}`,
        propertyIdNumber: String(70652 + nextNum),
        createdAt: new Date().toISOString().slice(0, 10),
        updatedAt: new Date().toISOString().slice(0, 10),
      };
      state.properties = [created, ...state.properties];
      return created;
    },
    async update(id: string, patch: Partial<Property>): Promise<Property> {
      await delay(160);
      let updated: Property | null = null;
      state.properties = state.properties.map((p) => {
        if (p.id !== id) return p;
        updated = { ...p, ...patch, updatedAt: new Date().toISOString().slice(0, 10) };
        return updated;
      });
      if (!updated) throw new Error("Property not found");
      return updated;
    },
  },

  units: {
    async list(branchId?: string, propertyId?: string): Promise<Unit[]> {
      await delay();
      let items = filterByBranch(state.units, branchId);
      if (propertyId) items = items.filter((u) => u.propertyId === propertyId);
      return items;
    },
    async create(input: Omit<Unit, "id">): Promise<Unit> {
      await delay(160);
      const created: Unit = { ...input, id: `unit-${Date.now()}` };
      state.units = [created, ...state.units];
      return created;
    },
    async update(id: string, patch: Partial<Unit>): Promise<Unit> {
      await delay(140);
      let updated: Unit | null = null;
      state.units = state.units.map((u) => {
        if (u.id !== id) return u;
        updated = { ...u, ...patch };
        return updated;
      });
      if (!updated) throw new Error("Unit not found");
      return updated;
    },
  },

  tenants: {
    async list(branchId?: string): Promise<Tenant[]> {
      await delay();
      return filterByBranch(state.tenants, branchId);
    },
    async create(input: Omit<Tenant, "id" | "code">): Promise<Tenant> {
      await delay(160);
      const created: Tenant = {
        ...input,
        id: `ten-${Date.now()}`,
        code: `T-${1001 + state.tenants.length}`,
      };
      state.tenants = [created, ...state.tenants];
      return created;
    },
  },

  leases: {
    async list(branchId?: string, propertyId?: string): Promise<LeaseRecord[]> {
      await delay();
      let items = filterByBranch(state.leases, branchId);
      if (propertyId) items = items.filter((l) => l.propertyId === propertyId);
      return items;
    },
    async create(input: Omit<LeaseRecord, "id" | "leaseNumber">): Promise<LeaseRecord> {
      await delay(160);
      const created: LeaseRecord = {
        ...input,
        id: `ls-${Date.now()}`,
        leaseNumber: `LSE-2026-${String(200 + state.leases.length)}`,
      };
      state.leases = [created, ...state.leases];
      return created;
    },
  },

  landlords: {
    async list(branchId?: string): Promise<Landlord[]> {
      await delay();
      return filterByBranch(state.landlords, branchId);
    },
    async create(input: Omit<Landlord, "id" | "code">): Promise<Landlord> {
      await delay(160);
      const created: Landlord = {
        ...input,
        id: `ll-${Date.now()}`,
        code: `LL-${201 + state.landlords.length}`,
      };
      state.landlords = [created, ...state.landlords];
      return created;
    },
  },

  maintenance: {
    async list(branchId?: string, propertyId?: string): Promise<MaintenanceJob[]> {
      await delay();
      let items = filterByBranch(state.maintenanceJobs, branchId);
      if (propertyId) items = items.filter((j) => j.propertyId === propertyId);
      return items;
    },
    async create(input: Omit<MaintenanceJob, "id" | "jobNumber">): Promise<MaintenanceJob> {
      await delay(160);
      const created: MaintenanceJob = {
        ...input,
        id: `mnt-${Date.now()}`,
        jobNumber: `JOB-${4401 + state.maintenanceJobs.length}`,
      };
      state.maintenanceJobs = [created, ...state.maintenanceJobs];
      return created;
    },
    async updateStatus(id: string, status: MaintenanceJob["status"]): Promise<MaintenanceJob> {
      await delay(120);
      let updated: MaintenanceJob | null = null;
      state.maintenanceJobs = state.maintenanceJobs.map((j) => {
        if (j.id !== id) return j;
        updated = { ...j, status };
        return updated;
      });
      if (!updated) throw new Error("Maintenance job not found");
      return updated;
    },
  },

  inspections: {
    async list(branchId?: string, propertyId?: string): Promise<Inspection[]> {
      await delay();
      let items = filterByBranch(state.inspections, branchId);
      if (propertyId) items = items.filter((i) => i.propertyId === propertyId);
      return items;
    },
    async create(input: Omit<Inspection, "id" | "reference">): Promise<Inspection> {
      await delay(160);
      const created: Inspection = {
        ...input,
        id: `ins-${Date.now()}`,
        reference: `INS-${901 + state.inspections.length}`,
      };
      state.inspections = [created, ...state.inspections];
      return created;
    },
    async updateStatus(id: string, status: Inspection["status"]): Promise<Inspection> {
      await delay(120);
      let updated: Inspection | null = null;
      state.inspections = state.inspections.map((i) => {
        if (i.id !== id) return i;
        updated = {
          ...i,
          status,
          completedDate: status === "Completed" ? new Date().toISOString().slice(0, 10) : i.completedDate,
        };
        return updated;
      });
      if (!updated) throw new Error("Inspection not found");
      return updated;
    },
  },

  keys: {
    async list(branchId?: string, propertyId?: string): Promise<KeyRecord[]> {
      await delay();
      let items = filterByBranch(state.keys, branchId);
      if (propertyId) items = items.filter((k) => k.propertyId === propertyId);
      return items;
    },
    async signOut(id: string, holderName: string, holderRole: string, dueBackAt: string): Promise<KeyRecord> {
      await delay(140);
      let updated: KeyRecord | null = null;
      state.keys = state.keys.map((k) => {
        if (k.id !== id) return k;
        updated = {
          ...k,
          holderName,
          holderRole,
          signedOutAt: new Date().toISOString(),
          dueBackAt,
          status: "Signed Out",
        };
        return updated;
      });
      if (!updated) throw new Error("Key record not found");
      return updated;
    },
    async returnKey(id: string): Promise<KeyRecord> {
      await delay(140);
      let updated: KeyRecord | null = null;
      state.keys = state.keys.map((k) => {
        if (k.id !== id) return k;
        updated = {
          ...k,
          holderName: null,
          holderRole: null,
          signedOutAt: null,
          dueBackAt: null,
          status: "In Office",
        };
        return updated;
      });
      if (!updated) throw new Error("Key record not found");
      return updated;
    },
    async create(input: Omit<KeyRecord, "id">): Promise<KeyRecord> {
      await delay(140);
      const created: KeyRecord = { ...input, id: `key-${Date.now()}` };
      state.keys = [created, ...state.keys];
      return created;
    },
  },

  compliance: {
    async list(branchId?: string, propertyId?: string): Promise<ComplianceItem[]> {
      await delay();
      let items = filterByBranch(state.compliance, branchId);
      if (propertyId) items = items.filter((c) => c.propertyId === propertyId);
      return items;
    },
    async create(input: Omit<ComplianceItem, "id">): Promise<ComplianceItem> {
      await delay(160);
      const created: ComplianceItem = { ...input, id: `cmp-${Date.now()}` };
      state.compliance = [created, ...state.compliance];
      return created;
    },
  },

  finance: {
    async listRentIncome(branchId?: string, propertyId?: string): Promise<RentIncomeRecord[]> {
      await delay();
      let items = filterByBranch(state.rentIncome, branchId);
      if (propertyId) items = items.filter((r) => r.propertyId === propertyId);
      return items;
    },
    async recordPayment(id: string, amountPaid: number): Promise<RentIncomeRecord> {
      await delay(140);
      let updated: RentIncomeRecord | null = null;
      state.rentIncome = state.rentIncome.map((r) => {
        if (r.id !== id) return r;
        const totalPaid = Math.min(r.amountDue, r.amountPaid + amountPaid);
        const status: RentIncomeRecord["status"] =
          totalPaid >= r.amountDue ? "Paid" : totalPaid > 0 ? "Partial" : r.status;
        updated = {
          ...r,
          amountPaid: totalPaid,
          paidDate: new Date().toISOString().slice(0, 10),
          status,
        };
        return updated;
      });
      if (!updated) throw new Error("Rent invoice not found");
      return updated;
    },
    async listPayouts(branchId?: string): Promise<LandlordPayout[]> {
      await delay();
      return filterByBranch(state.payouts, branchId);
    },
    async updatePayoutStatus(
      id: string,
      status: LandlordPayout["status"],
      expectedVersion?: number
    ): Promise<LandlordPayout> {
      await delay(140);
      let updated: LandlordPayout | null = null;
      state.payouts = state.payouts.map((p) => {
        if (p.id !== id) return p;
        if (expectedVersion !== undefined && p.version !== expectedVersion) {
          throw Object.assign(new Error("Payout was modified by another user; refresh and retry."), {
            status: 409,
          });
        }
        updated = {
          ...p,
          status,
          version: p.version + 1,
          updatedAt: new Date().toISOString(),
          approvedByUserId:
            status === "Processing" || status === "Paid" ? "usr-01" : p.approvedByUserId,
        };
        return updated;
      });
      if (!updated) throw new Error("Payout not found");
      return updated;
    },
    async listExpenses(branchId?: string, propertyId?: string): Promise<ExpenseRecord[]> {
      await delay();
      let items = filterByBranch(state.expenses, branchId);
      if (propertyId) items = items.filter((e) => e.propertyId === propertyId);
      return items;
    },
    async createExpense(input: Omit<ExpenseRecord, "id" | "reference">): Promise<ExpenseRecord> {
      await delay(160);
      const created: ExpenseRecord = {
        ...input,
        maintenanceJobId: input.maintenanceJobId ?? null,
        status: "Pending Approval",
        updatedAt: new Date().toISOString(),
        id: `exp-${Date.now()}`,
        reference: `EXP-${3101 + state.expenses.length}`,
      };
      state.expenses = [created, ...state.expenses];
      return created;
    },
    async updateExpenseStatus(
      id: string,
      status: ExpenseRecord["status"],
      expectedUpdatedAt?: string
    ): Promise<ExpenseRecord> {
      await delay(140);
      let updated: ExpenseRecord | null = null;
      state.expenses = state.expenses.map((e) => {
        if (e.id !== id) return e;
        if (expectedUpdatedAt && e.updatedAt !== expectedUpdatedAt) {
          throw Object.assign(new Error("Expense was modified by another user; refresh and retry."), {
            status: 409,
          });
        }
        updated = { ...e, status, updatedAt: new Date().toISOString() };
        return updated;
      });
      if (!updated) throw new Error("Expense not found");
      return updated;
    },
    async listContractors(): Promise<Contractor[]> {
      await delay();
      return [...state.contractors];
    },
    async createContractor(input: Omit<Contractor, "id" | "code">): Promise<Contractor> {
      await delay(160);
      const created: Contractor = {
        ...input,
        id: `con-${Date.now()}`,
        code: `VND-0${state.contractors.length + 1}`,
      };
      state.contractors = [created, ...state.contractors];
      return created;
    },
  },

  files: {
    async list(branchId?: string, propertyId?: string): Promise<DocumentFile[]> {
      await delay();
      let items = filterByBranch(state.files, branchId);
      if (propertyId) items = items.filter((f) => f.propertyId === propertyId);
      return items;
    },
    async upload(input: Omit<DocumentFile, "id" | "uploadedAt">): Promise<DocumentFile> {
      await delay(180);
      const created: DocumentFile = {
        ...input,
        id: `doc-${Date.now()}`,
        uploadedAt: new Date().toISOString().slice(0, 10),
      };
      state.files = [created, ...state.files];
      return created;
    },
    async remove(id: string): Promise<void> {
      await delay(120);
      state.files = state.files.filter((f) => f.id !== id);
    },
  },

  notifications: {
    async list(): Promise<NotificationItem[]> {
      await delay(100);
      return [...state.notifications];
    },
    async markRead(id: string): Promise<NotificationItem[]> {
      await delay(80);
      state.notifications = state.notifications.map((n) =>
        n.id === id ? { ...n, read: true } : n
      );
      return [...state.notifications];
    },
    async markAllRead(): Promise<NotificationItem[]> {
      await delay(80);
      state.notifications = state.notifications.map((n) => ({ ...n, read: true }));
      return [...state.notifications];
    },
  },

  admin: {
    async listBranches(): Promise<Branch[]> {
      await delay();
      return [...state.branches];
    },
    async createBranch(input: Omit<Branch, "id">): Promise<Branch> {
      await delay(160);
      const created: Branch = { ...input, id: `br-${Date.now()}` };
      state.branches = [...state.branches, created];
      return created;
    },
    async listEmployees(branchId?: string): Promise<Employee[]> {
      await delay();
      return filterByBranch(state.employees, branchId);
    },
    async createEmployee(input: Omit<Employee, "id" | "employeeCode">): Promise<Employee> {
      await delay(160);
      const created: Employee = {
        ...input,
        id: `emp-${Date.now()}`,
        employeeCode: `EMP-${126 + state.employees.length}`,
      };
      state.employees = [created, ...state.employees];
      return created;
    },
    async getSettings(): Promise<SystemSettings> {
      await delay(100);
      return { ...state.settings };
    },
    async updateSettings(patch: Partial<SystemSettings>): Promise<SystemSettings> {
      await delay(160);
      state.settings = { ...state.settings, ...patch };
      return { ...state.settings };
    },
  },
};
