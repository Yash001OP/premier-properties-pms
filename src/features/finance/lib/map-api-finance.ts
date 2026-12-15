import type {
  ExpenseRecord as ApiExpense,
  LandlordPayout as ApiPayout,
  RentIncomeRecord as ApiRent,
} from "@/types/entities";
import type {
  ExpenseCategory,
  ExpenseRecord,
  FinanceBranch,
  LandlordPayoutRecord,
  PaymentMethod,
  RentIncomeRecord,
} from "@/features/finance/data/finance-module-data";

function mapBranchLabel(branchIdOrName: string): FinanceBranch {
  const lower = branchIdOrName.toLowerCase();
  if (lower.includes("essex") || lower.includes("dagenham") || lower.includes("barking")) {
    return "Essex";
  }
  if (lower.includes("kent") || lower.includes("north")) {
    return "Kent";
  }
  return "London";
}

function mapRentStatus(status: ApiRent["status"]): RentIncomeRecord["status"] {
  if (status === "Paid") return "Paid / Receipted";
  if (status === "Partial") return "Part-paid";
  if (status === "Overdue") return "Overdue";
  return "Unreceipted";
}

function mapPayoutUiStatus(status: ApiPayout["status"]): LandlordPayoutRecord["status"] {
  if (status === "Paid") return "Paid / Receipted";
  if (status === "On Hold") return "Failed";
  if (status === "Processing") return "Pending";
  return "Unpaid";
}

function mapExpenseUiCategory(category: ApiExpense["category"]): ExpenseCategory {
  if (category === "Compliance") return "Compliance Certificates";
  if (category === "Utilities") return "Utilities";
  if (category === "Insurance") return "Insurance";
  if (category === "Council Tax") return "Council / Service Fees";
  if (category === "Legal") return "Other Expenses";
  return "Maintenance";
}

function mapExpenseUiStatus(status: ApiExpense["status"]): ExpenseRecord["status"] {
  if (status === "Paid") return "Paid / Receipted";
  if (status === "Approved") return "Pending";
  if (status === "Rejected") return "Unpaid";
  return "Unpaid";
}

export function mapApiRentToUi(item: ApiRent): RentIncomeRecord {
  return {
    id: item.id,
    invoiceNumber: item.invoiceNumber,
    tenantOrCouncilName: item.tenantName,
    payerType: item.payerType,
    propertyId: item.propertyId,
    propertyName: item.propertyTitle,
    unitName: item.unitCode,
    branch: mapBranchLabel(item.branchId),
    landlordName: "—",
    rentPeriod: item.dueDate.slice(0, 7),
    dueDate: item.dueDate,
    amountDue: item.amountDue,
    amountPaid: item.amountPaid,
    status: mapRentStatus(item.status),
    paymentHistory: [],
    auditHistory: [
      {
        id: `${item.id}-api`,
        timestamp: item.dueDate,
        actor: "System",
        summary: `Loaded from finance API (${item.status})`,
      },
    ],
  };
}

export function mapApiPayoutToUi(item: ApiPayout): LandlordPayoutRecord {
  return {
    id: item.id,
    payoutReference: item.reference,
    landlordId: item.landlordId,
    landlordName: item.landlordName,
    propertyId: "",
    propertyName: "—",
    branch: mapBranchLabel(item.branchId),
    payoutPeriod: item.period,
    periodDate: item.scheduledDate,
    rentCollected: item.grossRent,
    managementFees: item.managementFee,
    maintenanceDeductions: item.maintenanceDeductions,
    otherDeductions: 0,
    status: mapPayoutUiStatus(item.status),
    paymentHistory: [],
    auditHistory: [
      {
        id: `${item.id}-api`,
        timestamp: item.scheduledDate,
        actor: "System",
        summary: `Loaded from payouts API (${item.status})`,
      },
    ],
  };
}

export function mapApiExpenseToUi(item: ApiExpense): ExpenseRecord {
  return {
    id: item.id,
    expenseDate: item.date,
    category: mapExpenseUiCategory(item.category),
    description: item.description,
    propertyId: item.propertyId,
    propertyName: item.propertyTitle,
    branch: mapBranchLabel(item.branchId),
    landlordName: "—",
    contractorOrPayee: item.vendorName,
    linkedMaintenanceJobId: undefined,
    netAmount: item.amount,
    vatRate: 0,
    vatAmount: 0,
    grossAmount: item.amount,
    status: mapExpenseUiStatus(item.status),
    auditHistory: [
      {
        id: `${item.id}-api`,
        timestamp: item.date,
        actor: "System",
        summary: `Loaded from expenses API (${item.status})`,
      },
    ],
  };
}

export function mapUiPaymentMethodToApi(
  method: PaymentMethod
): "Bank Transfer" | "Direct Debit" | "Council BACS" | "Standing Order" {
  if (method === "Direct Debit") return "Direct Debit";
  if (method === "Standing Order") return "Standing Order";
  if (method === "Council BACS") return "Council BACS";
  return "Bank Transfer";
}
