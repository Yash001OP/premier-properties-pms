import {
  ComplianceStatus,
  ContractorStatus,
  ContractorTrade,
  DepositScheme,
  DocumentCategory,
  DocumentOwnerType,
  ExpenseCategory,
  ExpenseStatus,
  InspectionStatus,
  InspectionType,
  InvoiceStatus,
  InvoiceType,
  KeyStatus,
  KeyType,
  LandlordContractType,
  LandlordSignoffStatus,
  LandlordStatus,
  LeaseStatus,
  MaintenanceCategory,
  MaintenancePriority,
  MaintenanceStatus,
  NotificationCategory,
  NotificationSeverity,
  OrganisedBy,
  PayerType,
  PaymentMethod,
  PaymentResponsibility,
  PayoutStatus,
  PrismaClient,
  PropertyClassification,
  PropertyOccupancyStatus,
  PropertyPortfolioStatus,
  PropertyType,
  RecordStatus,
  StorageProvider,
  TenancyType,
  TenantStatus,
  TenantType,
  UnitRoomType,
  UnitStatus,
  UserStatus,
} from "@prisma/client";
import { hashPassword } from "../src/server/utils/crypto";
import { ALL_PERMISSIONS, ROLE_DEFINITIONS } from "../src/config/permissions";

const prisma = new PrismaClient();

const COMPANY_ID = "10000000-0000-4000-8000-000000000001";
const BRANCH_IDS = {
  east: "20000000-0000-4000-8000-000000000001",
  north: "20000000-0000-4000-8000-000000000002",
  essex: "20000000-0000-4000-8000-000000000003",
};

const USER_IDS = {
  director: "30000000-0000-4000-8000-000000000001",
  branchManager: "30000000-0000-4000-8000-000000000002",
  compliance: "30000000-0000-4000-8000-000000000003",
  propertyOfficer: "30000000-0000-4000-8000-000000000004",
  finance: "30000000-0000-4000-8000-000000000005",
  maintenance: "30000000-0000-4000-8000-000000000006",
  hr: "30000000-0000-4000-8000-000000000007",
};

async function main() {
  console.log("Seeding Premier Properties database...");

  // 1. Company
  await prisma.company.upsert({
    where: { id: COMPANY_ID },
    update: {},
    create: {
      id: COMPANY_ID,
      name: "Premier Properties",
      legalName: "Premier Properties London Ltd",
      tradingName: "Premier Properties",
      companyRegistrationNo: "11489203",
      timezone: "Europe/London",
      defaultCurrency: "GBP",
      dateFormat: "DD/MM/YYYY",
      complianceAlertDays: 30,
      leaseRenewalNoticeDays: 60,
      defaultManagementFeePercent: 12.0,
      emailDigestEnabled: true,
      smsUrgentAlertsEnabled: false,
      autoAssignMaintenance: false,
    },
  });

  // 2. Branches
  const branches = [
    {
      id: BRANCH_IDS.east,
      companyId: COMPANY_ID,
      code: "LDN-E",
      name: "East London",
      area: "East London & Ilford",
      address: "118 Cranbrook Road, Ilford",
      postcode: "IG1 4LZ",
      phone: "020 8554 1120",
      email: "eastlondon@premierproperties.co.uk",
      managerName: "Marcus Sterling",
      status: RecordStatus.ACTIVE,
    },
    {
      id: BRANCH_IDS.north,
      companyId: COMPANY_ID,
      code: "LDN-N",
      name: "North London",
      area: "Islington, Hackney & Enfield",
      address: "42 Upper Street, Islington",
      postcode: "N1 0PN",
      phone: "020 7359 4410",
      email: "northlondon@premierproperties.co.uk",
      managerName: "Rachel Green",
      status: RecordStatus.ACTIVE,
    },
    {
      id: BRANCH_IDS.essex,
      companyId: COMPANY_ID,
      code: "ESX-D",
      name: "Barking & Dagenham",
      area: "Romford, Barking & Dagenham",
      address: "19 Station Parade, Barking",
      postcode: "IG11 8TU",
      phone: "020 8594 8830",
      email: "dagenham@premierproperties.co.uk",
      managerName: "Tariq Mahmood",
      status: RecordStatus.ACTIVE,
    },
  ];

  for (const branch of branches) {
    await prisma.branch.upsert({
      where: { id: branch.id },
      update: { name: branch.name, area: branch.area, managerName: branch.managerName },
      create: branch,
    });
  }

  // 3. Permissions & Roles
  const extraPermissions = [
    { key: "maintenance:approve", module: "Maintenance", label: "Approve Maintenance Quotes & Sign-Offs" },
    { key: "documents:confidential", module: "Files", label: "Access Confidential Documents & Audit Logs" },
    { key: "audit:view", module: "Administration", label: "View System Audit Logs" },
  ];

  const permissionMap = new Map<string, string>();
  for (const p of [...ALL_PERMISSIONS, ...extraPermissions]) {
    const [, action = "view"] = p.key.split(":");
    const saved = await prisma.permission.upsert({
      where: { code: p.key },
      update: { module: p.module, description: p.label },
      create: {
        code: p.key,
        module: p.module,
        action,
        description: p.label,
      },
    });
    permissionMap.set(p.key, saved.id);
  }

  const roleIdMap = new Map<string, string>();
  for (const [roleCode, def] of Object.entries(ROLE_DEFINITIONS)) {
    const role = await prisma.role.upsert({
      where: { code: roleCode },
      update: { name: def.label, description: def.description },
      create: {
        code: roleCode,
        name: def.label,
        description: def.description,
        isSystem: true,
      },
    });
    roleIdMap.set(roleCode, role.id);

    const rolePerms: string[] = [...def.permissions];
    if (roleCode === "director") {
      rolePerms.push(
        "maintenance:approve",
        "finance:approve_payouts",
        "documents:confidential",
        "audit:view"
      );
    } else if (roleCode === "branch_manager") {
      rolePerms.push("maintenance:approve", "documents:confidential");
    } else if (roleCode === "compliance_officer") {
      rolePerms.push("documents:confidential");
    } else if (roleCode === "finance_accountant") {
      rolePerms.push("documents:confidential");
    }

    for (const permCode of rolePerms) {
      const permId = permissionMap.get(permCode);
      if (!permId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
        update: {},
        create: { roleId: role.id, permissionId: permId },
      });
    }
  }

  // 4. Users (Staff accounts)
  const defaultPasswordHash = hashPassword("PremierProps2026!");
  const usersSeed = [
    {
      id: USER_IDS.director,
      employeeCode: "EMP-101",
      email: "eleanor.vance@premierproperties.co.uk",
      firstName: "Eleanor",
      lastName: "Vance",
      fullName: "Eleanor Vance",
      phone: "07700 900112",
      department: "Executive",
      jobTitle: "Managing Director",
      avatarInitials: "EV",
      roleCode: "director",
      branchIds: [BRANCH_IDS.east, BRANCH_IDS.north, BRANCH_IDS.essex],
      primaryBranchId: null as string | null,
    },
    {
      id: USER_IDS.branchManager,
      employeeCode: "EMP-104",
      email: "marcus.sterling@premierproperties.co.uk",
      firstName: "Marcus",
      lastName: "Sterling",
      fullName: "Marcus Sterling",
      phone: "07700 900245",
      department: "Operations",
      jobTitle: "Branch Manager — East London",
      avatarInitials: "MS",
      roleCode: "branch_manager",
      branchIds: [BRANCH_IDS.east],
      primaryBranchId: BRANCH_IDS.east,
    },
    {
      id: USER_IDS.compliance,
      employeeCode: "EMP-108",
      email: "priya.patel@premierproperties.co.uk",
      firstName: "Priya",
      lastName: "Patel",
      fullName: "Priya Patel",
      phone: "07700 900311",
      department: "Compliance",
      jobTitle: "Senior Compliance Officer",
      avatarInitials: "PP",
      roleCode: "compliance_officer",
      branchIds: [BRANCH_IDS.east, BRANCH_IDS.north, BRANCH_IDS.essex],
      primaryBranchId: BRANCH_IDS.east,
    },
    {
      id: USER_IDS.propertyOfficer,
      employeeCode: "EMP-112",
      email: "daniel.okafor@premierproperties.co.uk",
      firstName: "Daniel",
      lastName: "Okafor",
      fullName: "Daniel Okafor",
      phone: "07700 900419",
      department: "Lettings",
      jobTitle: "Property Officer",
      avatarInitials: "DO",
      roleCode: "property_officer",
      branchIds: [BRANCH_IDS.north],
      primaryBranchId: BRANCH_IDS.north,
    },
    {
      id: USER_IDS.finance,
      employeeCode: "EMP-115",
      email: "hannah.reid@premierproperties.co.uk",
      firstName: "Hannah",
      lastName: "Reid",
      fullName: "Hannah Reid",
      phone: "07700 900522",
      department: "Finance",
      jobTitle: "Client Accounts Manager",
      avatarInitials: "HR",
      roleCode: "finance_accountant",
      branchIds: [BRANCH_IDS.east, BRANCH_IDS.north, BRANCH_IDS.essex],
      primaryBranchId: BRANCH_IDS.east,
    },
    {
      id: USER_IDS.maintenance,
      employeeCode: "EMP-119",
      email: "callum.hughes@premierproperties.co.uk",
      firstName: "Callum",
      lastName: "Hughes",
      fullName: "Callum Hughes",
      phone: "07700 900633",
      department: "Maintenance",
      jobTitle: "Maintenance Coordinator",
      avatarInitials: "CH",
      roleCode: "maintenance_coordinator",
      branchIds: [BRANCH_IDS.east],
      primaryBranchId: BRANCH_IDS.east,
    },
    {
      id: USER_IDS.hr,
      employeeCode: "EMP-122",
      email: "sophie.bennett@premierproperties.co.uk",
      firstName: "Sophie",
      lastName: "Bennett",
      fullName: "Sophie Bennett",
      phone: "07700 900744",
      department: "People & HR",
      jobTitle: "People & HR Lead",
      avatarInitials: "SB",
      roleCode: "hr",
      branchIds: [BRANCH_IDS.east, BRANCH_IDS.north, BRANCH_IDS.essex],
      primaryBranchId: BRANCH_IDS.east,
    },
  ];

  for (const u of usersSeed) {
    await prisma.user.upsert({
      where: { id: u.id },
      update: { fullName: u.fullName, jobTitle: u.jobTitle },
      create: {
        id: u.id,
        companyId: COMPANY_ID,
        employeeCode: u.employeeCode,
        email: u.email,
        passwordHash: defaultPasswordHash,
        firstName: u.firstName,
        lastName: u.lastName,
        fullName: u.fullName,
        phone: u.phone,
        department: u.department,
        jobTitle: u.jobTitle,
        avatarInitials: u.avatarInitials,
        status: UserStatus.ACTIVE,
      },
    });

    const roleId = roleIdMap.get(u.roleCode)!;
    const existingUserRole = await prisma.userRole.findFirst({
      where: {
        userId: u.id,
        roleId,
        companyId: COMPANY_ID,
        branchId: u.primaryBranchId,
      },
    });
    if (!existingUserRole) {
      await prisma.userRole.create({
        data: {
          userId: u.id,
          roleId,
          companyId: COMPANY_ID,
          branchId: u.primaryBranchId,
        },
      });
    }

    for (let i = 0; i < u.branchIds.length; i += 1) {
      const bId = u.branchIds[i];
      await prisma.userBranch.upsert({
        where: { userId_branchId: { userId: u.id, branchId: bId } },
        update: {},
        create: {
          userId: u.id,
          branchId: bId,
          isPrimary: i === 0,
        },
      });
    }
  }

  await prisma.branch.update({
    where: { id: BRANCH_IDS.east },
    data: { managerUserId: USER_IDS.branchManager },
  });

  // 5. Compliance Types (90, 60, 30, 7-day reminder windows)
  const complianceTypes = [
    { code: "CP12", name: "Gas Safety (CP12)", defaultValidityDays: 365 },
    { code: "EICR", name: "EICR Electrical", defaultValidityDays: 1825 },
    { code: "EPC", name: "EPC Rating", defaultValidityDays: 3650 },
    { code: "HMO_LICENCE", name: "HMO Licence", defaultValidityDays: 1825 },
    { code: "FRA", name: "Fire Risk Assessment", defaultValidityDays: 365 },
    { code: "LEGIONELLA", name: "Legionella Check", defaultValidityDays: 730 },
  ];

  const compTypeMap = new Map<string, string>();
  for (const ct of complianceTypes) {
    const saved = await prisma.complianceType.upsert({
      where: { code: ct.code },
      update: { name: ct.name },
      create: {
        code: ct.code,
        name: ct.name,
        defaultValidityDays: ct.defaultValidityDays,
        reminderPolicyJson: [90, 60, 30, 7],
      },
    });
    compTypeMap.set(ct.name, saved.id);
  }

  // 6. Landlords
  const ll1Id = "40000000-0000-4000-8000-000000000001";
  const ll2Id = "40000000-0000-4000-8000-000000000002";
  await prisma.landlord.upsert({
    where: { id: ll1Id },
    update: {},
    create: {
      id: ll1Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      code: "LL-201",
      name: "Klaxton Management Ltd",
      companyName: "Klaxton Management Ltd",
      email: "jfarchy@gmail.com",
      phone: "020 7946 0811",
      postalAddress: "14 Bishopsgate, London, EC2N 4BQ",
      managementFeePercent: 12.0,
      contractType: LandlordContractType.GUARANTEED_RENT,
      contractStartDate: new Date("2025-01-01"),
      contractEndDate: new Date("2028-01-01"),
      monthlyPayoutEstimate: 4250.0,
      paidDuringVoids: true,
      status: LandlordStatus.ACTIVE,
    },
  });
  await prisma.landlord.upsert({
    where: { id: ll2Id },
    update: {},
    create: {
      id: ll2Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.north,
      code: "LL-202",
      name: "District One Estates Ltd",
      companyName: "District One Estates Ltd",
      email: "kambombay@hotmail.com",
      phone: "020 7946 0922",
      postalAddress: "88 Upper Street, London, N1 0NP",
      managementFeePercent: 10.0,
      contractType: LandlordContractType.FULL_MANAGEMENT,
      contractStartDate: new Date("2025-03-01"),
      contractEndDate: new Date("2027-03-01"),
      monthlyPayoutEstimate: 3100.0,
      status: LandlordStatus.ACTIVE,
    },
  });

  // 7. Properties
  const prop1Id = "50000000-0000-4000-8000-000000000001";
  const prop2Id = "50000000-0000-4000-8000-000000000002";
  const prop3Id = "50000000-0000-4000-8000-000000000003";

  await prisma.property.upsert({
    where: { id: prop1Id },
    update: {},
    create: {
      id: prop1Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      landlordId: ll1Id,
      code: "P001",
      propertyIdNumber: "70653",
      title: "31 Blewitts Cottages, Rainham",
      addressLine1: "31 Blewitts Cottages, New Road",
      city: "Rainham, Essex",
      postcode: "RM13 8SL",
      uprn: "100021353753",
      udprn: "20437070",
      localAuthorityBorough: "London Borough of Havering",
      brmaArea: "Outer East London",
      type: PropertyType.HOUSE,
      classification: PropertyClassification.COUNCIL,
      bedrooms: 2,
      bathrooms: 1,
      maxOccupancy: 3,
      receptionRooms: 1,
      hasGas: true,
      requiresSelectiveLicence: true,
      area: "Rainham",
      portfolioStatus: PropertyPortfolioStatus.ACTIVE,
      occupancyStatus: PropertyOccupancyStatus.BOOKED,
      monthlyRentTarget: 2340.0,
      councilBorough: "Newham",
      councilPlacementRef: "NLA-B73645",
      councilNightlyRate: 77.0,
      guaranteedRentStartDate: new Date("2025-01-01"),
      guaranteedRentEndDate: new Date("2028-01-01"),
      guaranteedRentAmount: 1950.0,
      paidDuringVoids: true,
      createdByUserId: USER_IDS.director,
    },
  });

  await prisma.property.upsert({
    where: { id: prop2Id },
    update: {},
    create: {
      id: prop2Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.north,
      landlordId: ll2Id,
      code: "P002",
      propertyIdNumber: "70654",
      title: "Flat D, 37 Tollington Road",
      addressLine1: "Flat D, 37 Tollington Road",
      city: "London",
      postcode: "N7 6PB",
      uprn: "100021353801",
      localAuthorityBorough: "London Borough of Islington",
      brmaArea: "Inner North London",
      type: PropertyType.FLAT,
      classification: PropertyClassification.PRIVATE,
      bedrooms: 2,
      bathrooms: 1,
      maxOccupancy: 3,
      hasGas: true,
      requiresFra: true,
      area: "Islington",
      portfolioStatus: PropertyPortfolioStatus.ACTIVE,
      occupancyStatus: PropertyOccupancyStatus.BOOKED,
      monthlyRentTarget: 2150.0,
      createdByUserId: USER_IDS.propertyOfficer,
    },
  });

  await prisma.property.upsert({
    where: { id: prop3Id },
    update: {},
    create: {
      id: prop3Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.essex,
      landlordId: ll1Id,
      code: "P003",
      propertyIdNumber: "70655",
      title: "26 Langley Crescent, Dagenham",
      addressLine1: "26 Langley Crescent",
      city: "Dagenham, Essex",
      postcode: "RM9 4RX",
      uprn: "100021353902",
      localAuthorityBorough: "Barking & Dagenham",
      brmaArea: "Outer East London",
      type: PropertyType.HMO,
      classification: PropertyClassification.PRIVATE,
      bedrooms: 4,
      bathrooms: 2,
      maxOccupancy: 5,
      hasGas: true,
      requiresHmoLicence: true,
      requiresFra: true,
      area: "Dagenham",
      portfolioStatus: PropertyPortfolioStatus.ACTIVE,
      occupancyStatus: PropertyOccupancyStatus.AVAILABLE,
      monthlyRentTarget: 2800.0,
      createdByUserId: USER_IDS.director,
    },
  });

  // 8. Units
  const unit1Id = "60000000-0000-4000-8000-000000000001";
  const unit2Id = "60000000-0000-4000-8000-000000000002";
  const unit3Id = "60000000-0000-4000-8000-000000000003";

  await prisma.unit.upsert({
    where: { id: unit1Id },
    update: {},
    create: {
      id: unit1Id,
      companyId: COMPANY_ID,
      propertyId: prop1Id,
      branchId: BRANCH_IDS.east,
      code: "U-P001-01",
      unitNumber: "Whole House",
      floor: "Ground & 1st",
      type: UnitRoomType.WHOLE_HOUSE,
      bedrooms: 2,
      bathrooms: 1,
      monthlyRent: 2340.0,
      targetRent: 2340.0,
      currentRent: 2340.0,
      depositAmount: 0.0,
      status: UnitStatus.OCCUPIED,
    },
  });

  await prisma.unit.upsert({
    where: { id: unit2Id },
    update: {},
    create: {
      id: unit2Id,
      companyId: COMPANY_ID,
      propertyId: prop2Id,
      branchId: BRANCH_IDS.north,
      code: "U-P002-01",
      unitNumber: "Flat D",
      floor: "2nd",
      type: UnitRoomType.TWO_BED_FLAT,
      bedrooms: 2,
      bathrooms: 1,
      monthlyRent: 2150.0,
      targetRent: 2150.0,
      currentRent: 2150.0,
      depositAmount: 2480.0,
      status: UnitStatus.OCCUPIED,
    },
  });

  await prisma.unit.upsert({
    where: { id: unit3Id },
    update: {},
    create: {
      id: unit3Id,
      companyId: COMPANY_ID,
      propertyId: prop3Id,
      branchId: BRANCH_IDS.essex,
      code: "U-P003-R1",
      unitNumber: "Room 1 (En-suite)",
      floor: "Ground",
      type: UnitRoomType.EN_SUITE_ROOM,
      bedrooms: 1,
      bathrooms: 1,
      monthlyRent: 850.0,
      targetRent: 850.0,
      depositAmount: 850.0,
      voidSince: new Date("2026-11-20"),
      status: UnitStatus.AVAILABLE,
    },
  });

  // 9. Tenants & Leases
  const ten1Id = "70000000-0000-4000-8000-000000000001";
  const ten2Id = "70000000-0000-4000-8000-000000000002";

  await prisma.tenant.upsert({
    where: { id: ten1Id },
    update: {},
    create: {
      id: ten1Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      propertyId: prop1Id,
      unitCode: "U-P001-01",
      code: "T-000101",
      firstName: "Amina",
      lastName: "Begum",
      fullName: "Amina Begum",
      type: TenantType.COUNCIL_HOUSING,
      councilName: "London Borough of Newham",
      councilPlacementRef: "211921",
      email: "amina.begum@example.co.uk",
      phone: "07700 901100",
      moveInDate: new Date("2026-11-10"),
      monthlyRent: 2340.0,
      balance: 0.0,
      status: TenantStatus.ACTIVE,
    },
  });

  await prisma.tenant.upsert({
    where: { id: ten2Id },
    update: {},
    create: {
      id: ten2Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.north,
      propertyId: prop2Id,
      unitCode: "U-P002-01",
      code: "T-000102",
      firstName: "Oliver",
      lastName: "Kerr",
      fullName: "Oliver Kerr",
      type: TenantType.PRIVATE,
      email: "oliver.kerr@example.co.uk",
      phone: "07700 901200",
      rightToRentVerified: true,
      moveInDate: new Date("2026-06-01"),
      monthlyRent: 2150.0,
      balance: 650.0,
      status: TenantStatus.ARREARS,
    },
  });

  const lease1Id = "80000000-0000-4000-8000-000000000001";
  const lease2Id = "80000000-0000-4000-8000-000000000002";

  await prisma.lease.upsert({
    where: { id: lease1Id },
    update: {},
    create: {
      id: lease1Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      propertyId: prop1Id,
      unitId: unit1Id,
      landlordId: ll1Id,
      primaryTenantId: ten1Id,
      leaseNumber: "LSE-2026-201",
      tenancyType: TenancyType.COUNCIL_TA,
      startDate: new Date("2026-11-10"),
      endDate: new Date("2027-11-09"),
      rentAmount: 2340.0,
      depositAmount: 0.0,
      depositScheme: DepositScheme.DPS,
      status: LeaseStatus.ACTIVE,
    },
  });

  await prisma.lease.upsert({
    where: { id: lease2Id },
    update: {},
    create: {
      id: lease2Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.north,
      propertyId: prop2Id,
      unitId: unit2Id,
      landlordId: ll2Id,
      primaryTenantId: ten2Id,
      leaseNumber: "LSE-2026-202",
      tenancyType: TenancyType.PRIVATE_AST,
      startDate: new Date("2026-06-01"),
      endDate: new Date("2027-01-15"),
      rentAmount: 2150.0,
      depositAmount: 2480.0,
      depositScheme: DepositScheme.TDS,
      status: LeaseStatus.EXPIRING_SOON,
    },
  });

  // 10. Contractors & Maintenance Jobs
  const con1Id = "90000000-0000-4000-8000-000000000001";
  await prisma.contractor.upsert({
    where: { id: con1Id },
    update: {},
    create: {
      id: con1Id,
      companyId: COMPANY_ID,
      code: "VND-01",
      companyName: "SN Boiler & Plumbing Services",
      contactName: "Abdur Rahman",
      trade: ContractorTrade.PLUMBING_GAS,
      email: "dispatch@snboilers.co.uk",
      phone: "020 8550 9921",
      branchCoverage: "East London, North London, Barking & Dagenham",
      hourlyRate: 75.0,
      insuranceExpiry: new Date("2027-09-30"),
      rating: 4.8,
      status: ContractorStatus.APPROVED,
    },
  });

  const job1Id = "a0000000-0000-4000-8000-000000000001";
  await prisma.maintenanceJob.upsert({
    where: { id: job1Id },
    update: {},
    create: {
      id: job1Id,
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      propertyId: prop1Id,
      unitId: unit1Id,
      landlordId: ll1Id,
      contractorId: con1Id,
      assignedUserId: USER_IDS.maintenance,
      jobNumber: "JOB-4401",
      title: "Window not shutting properly",
      description: "Bedroom window hinge requires servicing and restrictor replacement.",
      reportedBy: "Amina Begum",
      reportedAt: new Date("2026-11-30"),
      reportedToLandlord: true,
      reportedToLandlordRaw: "v",
      landlordSignoffStatus: LandlordSignoffStatus.APPROVED,
      category: MaintenanceCategory.WINDOW_REPAIRS,
      priority: MaintenancePriority.MEDIUM,
      status: MaintenanceStatus.IN_PROGRESS,
      scheduledStart: new Date("2026-12-08"),
      scheduledEnd: new Date("2026-12-10"),
      organisedBy: OrganisedBy.PP,
      paymentResponsibility: PaymentResponsibility.DEDUCT_FROM_LL,
      paymentResponsibilityRaw: "Deduct from LL",
      estimatedCost: 165.0,
    },
  });

  // 11. Keys, Inspections, Compliance
  await prisma.keyRecord.upsert({
    where: { companyId_keyTag: { companyId: COMPANY_ID, keyTag: "KEY-P001-A" } },
    update: {},
    create: {
      companyId: COMPANY_ID,
      propertyId: prop1Id,
      branchId: BRANCH_IDS.east,
      keyTag: "KEY-P001-A",
      keyType: KeyType.MASTER_SET,
      status: KeyStatus.IN_OFFICE,
    },
  });

  await prisma.inspection.upsert({
    where: { companyId_reference: { companyId: COMPANY_ID, reference: "INS-901" } },
    update: {},
    create: {
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      propertyId: prop1Id,
      unitId: unit1Id,
      reference: "INS-901",
      type: InspectionType.PERIODIC,
      inspectorUserId: USER_IDS.compliance,
      inspectorName: "Priya Patel",
      scheduledAt: new Date("2026-12-15"),
      status: InspectionStatus.SCHEDULED,
      summary: "Fortnightly council TA property check.",
    },
  });

  const cp12TypeId = compTypeMap.get("Gas Safety (CP12)")!;
  await prisma.complianceRecord.upsert({
    where: { id: "b0000000-0000-4000-8000-000000000001" },
    update: {},
    create: {
      id: "b0000000-0000-4000-8000-000000000001",
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      propertyId: prop1Id,
      complianceTypeId: cp12TypeId,
      certificateType: "Gas Safety (CP12)",
      certificateNumber: "F21318E-G",
      issuedAt: new Date("2026-01-08"),
      expiresAt: new Date("2027-01-08"),
      provider: "SN Boiler Services (#925406)",
      status: ComplianceStatus.EXPIRING_SOON,
      documentName: "CP12-31-Blewitts.pdf",
    },
  });

  // 12. Finance: Invoices, Payout, Expense
  await prisma.invoice.upsert({
    where: { companyId_invoiceNumber: { companyId: COMPANY_ID, invoiceNumber: "PREMI008_PI62350" } },
    update: {},
    create: {
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      propertyId: prop1Id,
      unitId: unit1Id,
      leaseId: lease1Id,
      tenantId: ten1Id,
      landlordId: ll1Id,
      invoiceNumber: "PREMI008_PI62350",
      invoiceType: InvoiceType.COUNCIL_CHARGE,
      payerType: PayerType.COUNCIL,
      payerName: "London Borough of Newham",
      issueDate: new Date("2026-11-06"),
      dueDate: new Date("2026-11-20"),
      subtotal: 2480.0,
      taxTotal: 0.0,
      total: 2480.0,
      amountPaid: 2480.0,
      paymentMethod: PaymentMethod.COUNCIL_BACS,
      status: InvoiceStatus.PAID,
      paidDate: new Date("2026-11-20"),
    },
  });

  await prisma.invoice.upsert({
    where: { companyId_invoiceNumber: { companyId: COMPANY_ID, invoiceNumber: "INV-2026-1202" } },
    update: {},
    create: {
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.north,
      propertyId: prop2Id,
      unitId: unit2Id,
      leaseId: lease2Id,
      tenantId: ten2Id,
      landlordId: ll2Id,
      invoiceNumber: "INV-2026-1202",
      invoiceType: InvoiceType.RENT,
      payerType: PayerType.TENANT,
      payerName: "Oliver Kerr",
      issueDate: new Date("2026-12-01"),
      dueDate: new Date("2026-12-05"),
      subtotal: 2150.0,
      taxTotal: 0.0,
      total: 2150.0,
      amountPaid: 1500.0,
      paymentMethod: PaymentMethod.BANK_TRANSFER,
      status: InvoiceStatus.OVERDUE,
    },
  });

  await prisma.landlordPayout.upsert({
    where: { companyId_reference: { companyId: COMPANY_ID, reference: "PAY-2026-12-01" } },
    update: {
      version: 1,
      preparedByUserId: USER_IDS.finance,
      status: PayoutStatus.SCHEDULED,
      approvedByUserId: null,
      approvedAt: null,
    },
    create: {
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      landlordId: ll1Id,
      propertyId: prop1Id,
      reference: "PAY-2026-12-01",
      period: "December 2026",
      periodStart: new Date("2026-12-01"),
      periodEnd: new Date("2026-12-31"),
      grossAmount: 2340.0,
      managementFee: 280.8,
      deductions: 165.0,
      netAmount: 1894.2,
      scheduledDate: new Date("2026-12-28"),
      status: PayoutStatus.SCHEDULED,
      version: 1,
      preparedByUserId: USER_IDS.finance,
    },
  });

  await prisma.expense.upsert({
    where: { companyId_reference: { companyId: COMPANY_ID, reference: "EXP-3101" } },
    update: {},
    create: {
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      propertyId: prop1Id,
      maintenanceJobId: job1Id,
      contractorId: con1Id,
      reference: "EXP-3101",
      category: ExpenseCategory.MAINTENANCE,
      vendorName: "SN Boiler & Plumbing Services",
      incurredAt: new Date("2026-12-02"),
      amount: 165.0,
      rechargeableToLandlord: true,
      status: ExpenseStatus.APPROVED,
      description: "Window hinge & restrictor repair",
      createdByUserId: USER_IDS.maintenance,
    },
  });

  // 13. Document & Notification
  await prisma.document.upsert({
    where: { id: "c0000000-0000-4000-8000-000000000001" },
    update: {},
    create: {
      id: "c0000000-0000-4000-8000-000000000001",
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      provider: StorageProvider.GOOGLE_DRIVE,
      providerFileId: "gdrive-demo-file-001",
      providerFolderId: "gdrive-demo-folder-001",
      name: "CP12-31-Blewitts.pdf",
      mimeType: "application/pdf",
      fileType: "PDF",
      sizeBytes: 412000,
      fileSizeLabel: "412 KB",
      ownerType: DocumentOwnerType.PROPERTY,
      ownerId: prop1Id,
      propertyId: prop1Id,
      entityReference: "P001",
      category: DocumentCategory.COMPLIANCE_CERTIFICATE,
      isConfidential: false,
      uploadedByUserId: USER_IDS.compliance,
      uploadedByName: "Priya Patel",
    },
  });

  await prisma.notification.upsert({
    where: { id: "d0000000-0000-4000-8000-000000000001" },
    update: {},
    create: {
      id: "d0000000-0000-4000-8000-000000000001",
      companyId: COMPANY_ID,
      branchId: BRANCH_IDS.east,
      title: "Gas Safety (CP12) Expiring Within 32 Days",
      message: "31 Blewitts Cottages (P001) CP12 certificate expires on 08/01/2027.",
      category: NotificationCategory.COMPLIANCE,
      severity: NotificationSeverity.WARNING,
      href: "/compliance",
      relatedEntityType: "PROPERTY",
      relatedEntityId: prop1Id,
    },
  });

  console.log("Seed completed successfully.");
}

main()
  .catch((error) => {
    console.error("Seed error:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
