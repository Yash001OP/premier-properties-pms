import type { Permission } from "@/types/entities";

export interface NavItem {
  id: string;
  label: string;
  shortLabel: string;
  href: string;
  permission: Permission;
  matchPrefixes: string[];
}

export const PRIMARY_NAV_ITEMS: NavItem[] = [
  {
    id: "properties",
    label: "Properties",
    shortLabel: "Properties",
    href: "/properties",
    permission: "properties:view",
    matchPrefixes: ["/properties"],
  },
  {
    id: "tenants",
    label: "Tenants & Councils",
    shortLabel: "Tenants",
    href: "/tenants",
    permission: "tenants:view",
    matchPrefixes: ["/tenants"],
  },
  {
    id: "landlords",
    label: "Landlords",
    shortLabel: "Landlords",
    href: "/landlords",
    permission: "landlords:view",
    matchPrefixes: ["/landlords"],
  },
  {
    id: "maintenance",
    label: "Maintenance & Jobs",
    shortLabel: "Maintenance",
    href: "/maintenance",
    permission: "maintenance:view",
    matchPrefixes: ["/maintenance"],
  },
  {
    id: "compliance",
    label: "Compliance & Renewals",
    shortLabel: "Compliance",
    href: "/compliance",
    permission: "compliance:view",
    matchPrefixes: ["/compliance"],
  },
  {
    id: "finance",
    label: "Finance",
    shortLabel: "Finance",
    href: "/finance",
    permission: "finance:view",
    matchPrefixes: ["/finance"],
  },
  {
    id: "reports",
    label: "Reports",
    shortLabel: "Reports",
    href: "/reports",
    permission: "reports:view",
    matchPrefixes: ["/reports"],
  },
  {
    id: "files",
    label: "Files & Notifications",
    shortLabel: "Files",
    href: "/files",
    permission: "files:view",
    matchPrefixes: ["/files"],
  },
  {
    id: "admin",
    label: "Admin",
    shortLabel: "Admin",
    href: "/admin",
    permission: "admin:view",
    matchPrefixes: ["/admin", "/branches", "/employees"],
  },
];

export interface QuickAddItem {
  label: string;
  description: string;
  href: string;
  permission: Permission;
}

export const QUICK_ADD_ITEMS: QuickAddItem[] = [
  {
    label: "Add Property",
    description: "Register a new residential or HMO property",
    href: "/properties?action=new",
    permission: "properties:write",
  },
  {
    label: "Add Tenant / Council",
    description: "Create a tenant record and link to a unit",
    href: "/tenants?action=new",
    permission: "tenants:write",
  },
  {
    label: "Log Maintenance Job",
    description: "Raise a repair ticket and assign a contractor",
    href: "/maintenance/new",
    permission: "maintenance:write",
  },
  {
    label: "Schedule Inspection",
    description: "Book a routine, move-in, or HMO inspection",
    href: "/maintenance/inspections?action=new",
    permission: "inspections:write",
  },
  {
    label: "Add Compliance Certificate",
    description: "Upload Gas Safety, EICR, EPC, or HMO licence",
    href: "/compliance?action=new",
    permission: "compliance:write",
  },
  {
    label: "Record Expense",
    description: "Log a maintenance or operational invoice",
    href: "/finance/expenses?action=new",
    permission: "finance:write",
  },
];
