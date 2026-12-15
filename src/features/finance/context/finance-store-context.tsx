"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { apiRequest, IS_MOCK_MODE } from "@/lib/api-client";
import { financeService } from "@/services/api";
import {
  SAVED_INVOICE_BANK_ACCOUNTS,
  getInvoiceBranchBrand,
  resolveInvoiceBranchId,
  type CreatedInvoiceRecord,
  type InvoiceBankDetails,
  type InvoiceBranchId,
  type SavedBankAccountOption,
} from "@/features/finance/lib/invoice-branding";
import {
  mapApiExpenseToUi,
  mapApiPayoutToUi,
  mapApiRentToUi,
  mapUiPaymentMethodToApi,
} from "@/features/finance/lib/map-api-finance";
import {
  FINANCE_PROPERTIES,
  INITIAL_EXPENSE_RECORDS,
  INITIAL_LANDLORD_PAYOUTS,
  INITIAL_RENT_INCOME_RECORDS,
  calcExpenseVat,
  calcPayoutTotals,
  calcRentBalance,
  formatGbp,
  formatUkDate,
  roundCurrency,
  type ExpenseCategory,
  type ExpenseRecord,
  type LandlordPayoutRecord,
  type PaymentMethod,
  type RentIncomeRecord,
} from "@/features/finance/data/finance-module-data";
import { useBranch } from "@/hooks/use-branch";

export interface RecordRentPaymentPayload {
  amount: number;
  paymentDate: string;
  method: PaymentMethod;
  reference: string;
  notes?: string;
}

export interface RecordPayoutPaymentPayload {
  paymentDate: string;
  paymentMethod: PaymentMethod;
  paymentReference: string;
}

export interface UpsertExpensePayload {
  expenseDate: string;
  category: ExpenseCategory;
  description: string;
  propertyId: string;
  unitName?: string;
  contractorOrPayee: string;
  linkedMaintenanceJobId?: string;
  linkedComplianceRecordId?: string;
  netAmount: number;
  vatRate: number;
  status: ExpenseRecord["status"];
  paymentDate?: string;
  paymentReference?: string;
  notes?: string;
  attachmentName?: string;
  attachmentSize?: string;
}

export interface CreateInvoicePayload {
  invoiceDate: string;
  dueDate: string;
  propertyId: string;
  propertyCode: string;
  propertyAddress: string;
  branchId: string;
  branchName?: string | null;
  reference: string;
  recipientName: string;
  recipientAddress: string;
  description: string;
  quantity: number;
  unitPrice: number;
  bankDetails: InvoiceBankDetails;
  saveCustomBankForSession?: boolean;
}

interface FinanceStoreContextValue {
  rentRecords: RentIncomeRecord[];
  payoutRecords: LandlordPayoutRecord[];
  expenseRecords: ExpenseRecord[];
  createdInvoices: CreatedInvoiceRecord[];
  savedBankAccounts: SavedBankAccountOption[];
  isDuplicatePaymentReference: (ref: string, ignoreRecordId?: string) => boolean;
  isDuplicateInvoiceReference: (ref: string) => boolean;
  createInvoice: (
    payload: CreateInvoicePayload
  ) => Promise<{ ok: boolean; invoice?: CreatedInvoiceRecord; error?: string }>;
  recordRentPayment: (
    rentId: string,
    payload: RecordRentPaymentPayload
  ) => Promise<{ ok: boolean; error?: string }>;
  recordPayoutPayment: (
    payoutId: string,
    payload: RecordPayoutPaymentPayload
  ) => { ok: boolean; error?: string };
  addExpense: (payload: UpsertExpensePayload) => { ok: boolean; error?: string };
  updateExpense: (
    expenseId: string,
    payload: UpsertExpensePayload
  ) => { ok: boolean; error?: string };
}

const FinanceStoreContext = createContext<FinanceStoreContextValue | null>(null);

function todayUkLabel(): string {
  const now = new Date();
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${String(now.getDate()).padStart(2, "0")} ${months[now.getMonth()]} ${now.getFullYear()}`;
}

export function FinanceStoreProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { activeBranchId, hasBranchAssignment } = useBranch();
  const usingApi = !IS_MOCK_MODE;
  const [rentRecords, setRentRecords] = useState<RentIncomeRecord[]>(
    usingApi ? [] : INITIAL_RENT_INCOME_RECORDS
  );
  const [payoutRecords, setPayoutRecords] = useState<LandlordPayoutRecord[]>(
    usingApi ? [] : INITIAL_LANDLORD_PAYOUTS
  );
  const [expenseRecords, setExpenseRecords] = useState<ExpenseRecord[]>(
    usingApi ? [] : INITIAL_EXPENSE_RECORDS
  );
  const [createdInvoices, setCreatedInvoices] = useState<CreatedInvoiceRecord[]>([]);
  const [savedBankAccounts, setSavedBankAccounts] = useState<SavedBankAccountOption[]>(
    SAVED_INVOICE_BANK_ACCOUNTS
  );
  const isSubmittingInvoiceRef = useRef(false);

  useEffect(() => {
    if (!usingApi || !hasBranchAssignment) return;
    let active = true;
    const branchId = activeBranchId === "all" ? undefined : activeBranchId;
    Promise.all([
      financeService.listRentIncome(branchId),
      financeService.listPayouts(branchId),
      financeService.listExpenses(branchId),
    ])
      .then(([rents, payouts, expenses]) => {
        if (!active) return;
        setRentRecords(rents.map(mapApiRentToUi));
        setPayoutRecords(payouts.map(mapApiPayoutToUi));
        setExpenseRecords(expenses.map(mapApiExpenseToUi));
      })
      .catch(() => {
        if (!active) return;
        setRentRecords([]);
        setPayoutRecords([]);
        setExpenseRecords([]);
      });
    return () => {
      active = false;
    };
  }, [usingApi, hasBranchAssignment, activeBranchId]);

  const isDuplicateInvoiceReference = useCallback(
    (ref: string): boolean => {
      const normalized = ref.trim().toLowerCase();
      if (!normalized) return false;
      const inCreated = createdInvoices.some(
        (inv) => inv.reference.trim().toLowerCase() === normalized
      );
      const inRent = rentRecords.some(
        (r) => r.invoiceNumber.trim().toLowerCase() === normalized
      );
      return inCreated || inRent;
    },
    [createdInvoices, rentRecords]
  );

  const createInvoice = useCallback(
    async (
      payload: CreateInvoicePayload
    ): Promise<{ ok: boolean; invoice?: CreatedInvoiceRecord; error?: string }> => {
      if (isSubmittingInvoiceRef.current) {
        return { ok: false, error: "An invoice save is already in progress." };
      }

      const reference = payload.reference.trim();
      if (!reference) {
        return { ok: false, error: "Invoice reference is required." };
      }
      if (isDuplicateInvoiceReference(reference)) {
        return {
          ok: false,
          error: `An invoice with reference "${reference}" already exists. Use a unique reference.`,
        };
      }
      if (!Number.isFinite(payload.quantity) || payload.quantity <= 0) {
        return { ok: false, error: "Quantity must be greater than 0." };
      }
      if (!Number.isFinite(payload.unitPrice) || payload.unitPrice <= 0) {
        return { ok: false, error: "Unit price must be greater than £0.00." };
      }

      isSubmittingInvoiceRef.current = true;
      try {
        const resolvedBranchId: InvoiceBranchId = resolveInvoiceBranchId(
          payload.branchId,
          payload.branchName
        );
        const brand = getInvoiceBranchBrand(resolvedBranchId);
        const totalPrice = roundCurrency(payload.quantity * payload.unitPrice);

        let persistenceMode: CreatedInvoiceRecord["persistenceMode"] = "session_preview";
        let backendInvoiceNumber: string | undefined;
        let persistedId = `inv-created-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

        if (!IS_MOCK_MODE) {
          try {
            const apiResponse = await apiRequest<{ id: string; invoiceNumber?: string }>(
              "/invoices",
              {
                method: "POST",
                body: {
                  propertyId: payload.propertyId,
                  invoiceType: "FEE",
                  payerType: "Tenant",
                  payerName: payload.recipientName.trim(),
                  dueDate: payload.dueDate,
                  paymentMethod: "Bank Transfer",
                  items: [
                    {
                      description: payload.description.trim(),
                      quantity: payload.quantity,
                      unitPrice: payload.unitPrice,
                      taxRate: 0,
                    },
                  ],
                },
              }
            );
            persistenceMode = "api";
            persistedId = apiResponse.id ?? persistedId;
            backendInvoiceNumber = apiResponse.invoiceNumber;
          } catch (err) {
            const message =
              err instanceof Error
                ? err.message
                : "Backend invoice API rejected the request.";
            return { ok: false, error: message };
          }
        }

        const created: CreatedInvoiceRecord = {
          id: persistedId,
          reference,
          invoiceDate: payload.invoiceDate,
          dueDate: payload.dueDate,
          propertyId: payload.propertyId,
          propertyCode: payload.propertyCode,
          propertyAddress: payload.propertyAddress,
          branchId: resolvedBranchId,
          branchDisplayName: brand.displayName,
          recipientName: payload.recipientName.trim(),
          recipientAddress: payload.recipientAddress.trim(),
          description: payload.description.trim(),
          quantity: payload.quantity,
          unitPrice: roundCurrency(payload.unitPrice),
          totalPrice,
          bankDetails: payload.bankDetails,
          createdAt: new Date().toISOString(),
          persistenceMode,
          backendInvoiceNumber,
        };

        setCreatedInvoices((prev) => [created, ...prev]);

        if (
          payload.bankDetails.source === "custom" &&
          payload.saveCustomBankForSession
        ) {
          const newSaved: SavedBankAccountOption = {
            id: `bank-custom-${Date.now()}`,
            branchId: resolvedBranchId,
            label: `${payload.bankDetails.accountName} (${payload.bankDetails.bankName})`,
            accountName: payload.bankDetails.accountName,
            bankName: payload.bankDetails.bankName,
            sortCode: payload.bankDetails.sortCode,
            accountNumber: payload.bankDetails.accountNumber,
          };
          setSavedBankAccounts((prev) => [newSaved, ...prev]);
        }

        return { ok: true, invoice: created };
      } finally {
        isSubmittingInvoiceRef.current = false;
      }
    },
    [isDuplicateInvoiceReference]
  );

  const isDuplicatePaymentReference = useCallback(
    (ref: string, ignoreRecordId?: string): boolean => {
      const normalized = ref.trim().toLowerCase();
      if (!normalized) return false;

      const inRent = rentRecords.some((r) =>
        r.paymentHistory.some((p) => p.reference.trim().toLowerCase() === normalized)
      );
      const inPayouts = payoutRecords.some(
        (p) =>
          p.id !== ignoreRecordId &&
          p.paymentReference?.trim().toLowerCase() === normalized
      );
      const inExpenses = expenseRecords.some(
        (e) =>
          e.id !== ignoreRecordId &&
          e.paymentReference?.trim().toLowerCase() === normalized
      );

      return inRent || inPayouts || inExpenses;
    },
    [rentRecords, payoutRecords, expenseRecords]
  );

  const recordRentPayment = useCallback(
    async (
      rentId: string,
      payload: RecordRentPaymentPayload
    ): Promise<{ ok: boolean; error?: string }> => {
      const target = rentRecords.find((r) => r.id === rentId);
      if (!target) return { ok: false, error: "Rent record not found." };

      const balance = calcRentBalance(target);
      if (payload.amount <= 0) {
        return { ok: false, error: "Payment amount must be greater than £0.00." };
      }
      if (payload.amount > balance) {
        return {
          ok: false,
          error: `Payment cannot exceed the outstanding balance of ${formatGbp(balance, true)}.`,
        };
      }
      if (!payload.paymentDate) {
        return { ok: false, error: "Payment date is required." };
      }
      if (!payload.reference.trim()) {
        return { ok: false, error: "Payment reference is required." };
      }
      if (isDuplicatePaymentReference(payload.reference)) {
        return {
          ok: false,
          error: `Duplicate payment reference "${payload.reference.trim()}" already exists.`,
        };
      }

      if (usingApi) {
        try {
          const updated = await financeService.recordPayment(rentId, payload.amount, {
            method: mapUiPaymentMethodToApi(payload.method),
            externalReference: payload.reference.trim(),
            idempotencyKey: `ui-rent-${rentId}-${payload.reference.trim()}`,
          });
          setRentRecords((prev) =>
            prev.map((rec) => (rec.id === rentId ? mapApiRentToUi(updated) : rec))
          );
          void financeService.listRentIncome(
            activeBranchId === "all" ? undefined : activeBranchId
          ).then((rents) => setRentRecords(rents.map(mapApiRentToUi)));
          return { ok: true };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error ? error.message : "Failed to record payment via API",
          };
        }
      }

      const today = todayUkLabel();
      const nextPaid = roundCurrency(target.amountPaid + payload.amount);
      const remaining = roundCurrency(Math.max(0, target.amountDue - nextPaid));
      const nextStatus: RentIncomeRecord["status"] =
        remaining === 0 ? "Paid / Receipted" : "Part-paid";

      setRentRecords((prev) =>
        prev.map((rec) => {
          if (rec.id !== rentId) return rec;
          return {
            ...rec,
            amountPaid: nextPaid,
            status: nextStatus,
            paymentHistory: [
              {
                id: `${rec.id}-rp-${rec.paymentHistory.length + 1}`,
                paymentDate: payload.paymentDate,
                amount: roundCurrency(payload.amount),
                method: payload.method,
                reference: payload.reference.trim(),
                recordedBy: "Sarah Jenkins",
                notes: payload.notes?.trim() || undefined,
              },
              ...rec.paymentHistory,
            ],
            auditHistory: [
              {
                id: `${rec.id}-ra-${rec.auditHistory.length + 1}`,
                timestamp: today,
                actor: "Sarah Jenkins",
                summary:
                  remaining === 0
                    ? `Payment of ${formatGbp(payload.amount, true)} received (${payload.reference.trim()}). Invoice Paid / Receipted.`
                    : `Partial payment of ${formatGbp(payload.amount, true)} received (${payload.reference.trim()}). Remaining balance: ${formatGbp(remaining, true)}.`,
                previousSnapshot: `Previous Amount Paid: ${formatGbp(rec.amountPaid, true)} (${rec.status})`,
              },
              ...rec.auditHistory,
            ],
          };
        })
      );

      return { ok: true };
    },
    [rentRecords, isDuplicatePaymentReference, usingApi, activeBranchId]
  );

  const recordPayoutPayment = useCallback(
    (
      payoutId: string,
      payload: RecordPayoutPaymentPayload
    ): { ok: boolean; error?: string } => {
      const target = payoutRecords.find((p) => p.id === payoutId);
      if (!target) return { ok: false, error: "Payout record not found." };

      if (!payload.paymentDate) {
        return { ok: false, error: "Payment date is required before marking Paid." };
      }
      if (!payload.paymentReference.trim()) {
        return {
          ok: false,
          error: "Payment reference is required before marking Paid.",
        };
      }
      if (isDuplicatePaymentReference(payload.paymentReference, payoutId)) {
        return {
          ok: false,
          error: `Duplicate payment reference "${payload.paymentReference.trim()}" already exists.`,
        };
      }

      const { netPayable } = calcPayoutTotals(target);
      const today = todayUkLabel();

      setPayoutRecords((prev) =>
        prev.map((rec) => {
          if (rec.id !== payoutId) return rec;
          return {
            ...rec,
            status: "Paid / Receipted",
            paymentDate: payload.paymentDate,
            paymentMethod: payload.paymentMethod,
            paymentReference: payload.paymentReference.trim(),
            paymentHistory: [
              {
                id: `${rec.id}-ph-${rec.paymentHistory.length + 1}`,
                date: payload.paymentDate,
                amount: netPayable,
                method: payload.paymentMethod,
                reference: payload.paymentReference.trim(),
                recordedBy: "Sarah Jenkins",
              },
              ...rec.paymentHistory,
            ],
            auditHistory: [
              {
                id: `${rec.id}-pa-${rec.auditHistory.length + 1}`,
                timestamp: today,
                actor: "Sarah Jenkins",
                summary: `Marked Paid / Receipted (${formatGbp(netPayable, true)}) via ${payload.paymentMethod} · Ref ${payload.paymentReference.trim()}.`,
                previousSnapshot: `Previous status: ${rec.status}`,
              },
              ...rec.auditHistory,
            ],
          };
        })
      );

      return { ok: true };
    },
    [payoutRecords, isDuplicatePaymentReference]
  );

  const addExpense = useCallback(
    (payload: UpsertExpensePayload): { ok: boolean; error?: string } => {
      if (payload.netAmount <= 0) {
        return { ok: false, error: "Net amount must be greater than £0.00." };
      }
      if (
        payload.paymentReference?.trim() &&
        isDuplicatePaymentReference(payload.paymentReference)
      ) {
        return {
          ok: false,
          error: `Duplicate payment reference "${payload.paymentReference.trim()}" already exists.`,
        };
      }
      if (
        payload.status === "Paid / Receipted" &&
        (!payload.paymentDate || !payload.paymentReference?.trim())
      ) {
        return {
          ok: false,
          error:
            "Payment Date and Payment Reference are required when status is Paid / Receipted.",
        };
      }

      const prop =
        FINANCE_PROPERTIES.find((p) => p.propertyId === payload.propertyId) ??
        FINANCE_PROPERTIES[0];
      const { vatAmount, grossAmount } = calcExpenseVat(
        payload.netAmount,
        payload.vatRate
      );
      const today = todayUkLabel();
      const id = `exp-${String(expenseRecords.length + 101)}`;

      const created: ExpenseRecord = {
        id,
        expenseDate: payload.expenseDate,
        category: payload.category,
        description: payload.description.trim(),
        propertyId: prop.propertyId,
        propertyName: prop.propertyName,
        unitName: payload.unitName?.trim() || undefined,
        branch: prop.branch,
        landlordName: prop.landlordName,
        contractorOrPayee: payload.contractorOrPayee.trim(),
        linkedMaintenanceJobId: payload.linkedMaintenanceJobId?.trim() || undefined,
        linkedComplianceRecordId: payload.linkedComplianceRecordId?.trim() || undefined,
        netAmount: roundCurrency(payload.netAmount),
        vatRate: payload.vatRate,
        vatAmount,
        grossAmount,
        status: payload.status,
        paymentDate: payload.paymentDate || undefined,
        paymentReference: payload.paymentReference?.trim() || undefined,
        notes: payload.notes?.trim() || undefined,
        attachmentName: payload.attachmentName || undefined,
        attachmentSize: payload.attachmentSize || undefined,
        auditHistory: [
          {
            id: `${id}-ea-1`,
            timestamp: today,
            actor: "Sarah Jenkins",
            summary: `Expense created (${formatGbp(payload.netAmount, true)} net + ${formatGbp(vatAmount, true)} VAT = ${formatGbp(grossAmount, true)} gross).`,
          },
        ],
      };

      setExpenseRecords((prev) => [created, ...prev]);
      return { ok: true };
    },
    [expenseRecords.length, isDuplicatePaymentReference]
  );

  const updateExpense = useCallback(
    (
      expenseId: string,
      payload: UpsertExpensePayload
    ): { ok: boolean; error?: string } => {
      const existing = expenseRecords.find((e) => e.id === expenseId);
      if (!existing) return { ok: false, error: "Expense record not found." };
      if (payload.netAmount <= 0) {
        return { ok: false, error: "Net amount must be greater than £0.00." };
      }
      if (
        payload.paymentReference?.trim() &&
        isDuplicatePaymentReference(payload.paymentReference, expenseId)
      ) {
        return {
          ok: false,
          error: `Duplicate payment reference "${payload.paymentReference.trim()}" already exists.`,
        };
      }
      if (
        payload.status === "Paid / Receipted" &&
        (!payload.paymentDate || !payload.paymentReference?.trim())
      ) {
        return {
          ok: false,
          error:
            "Payment Date and Payment Reference are required when status is Paid / Receipted.",
        };
      }

      const prop =
        FINANCE_PROPERTIES.find((p) => p.propertyId === payload.propertyId) ??
        FINANCE_PROPERTIES[0];
      const { vatAmount, grossAmount } = calcExpenseVat(
        payload.netAmount,
        payload.vatRate
      );
      const today = todayUkLabel();

      // Mandatory Section 9: Preserve previous values in mock audit history when editing!
      const prevSnapshot = `Date: ${formatUkDate(existing.expenseDate)} | Category: ${existing.category} | Net: ${formatGbp(existing.netAmount, true)} | VAT: ${formatGbp(existing.vatAmount, true)} | Gross: ${formatGbp(existing.grossAmount, true)} | Status: ${existing.status}`;

      setExpenseRecords((prev) =>
        prev.map((rec) => {
          if (rec.id !== expenseId) return rec;
          return {
            ...rec,
            expenseDate: payload.expenseDate,
            category: payload.category,
            description: payload.description.trim(),
            propertyId: prop.propertyId,
            propertyName: prop.propertyName,
            unitName: payload.unitName?.trim() || undefined,
            branch: prop.branch,
            landlordName: prop.landlordName,
            contractorOrPayee: payload.contractorOrPayee.trim(),
            linkedMaintenanceJobId: payload.linkedMaintenanceJobId?.trim() || undefined,
            linkedComplianceRecordId:
              payload.linkedComplianceRecordId?.trim() || undefined,
            netAmount: roundCurrency(payload.netAmount),
            vatRate: payload.vatRate,
            vatAmount,
            grossAmount,
            status: payload.status,
            paymentDate: payload.paymentDate || undefined,
            paymentReference: payload.paymentReference?.trim() || undefined,
            notes: payload.notes?.trim() || undefined,
            attachmentName: payload.attachmentName ?? rec.attachmentName,
            attachmentSize: payload.attachmentSize ?? rec.attachmentSize,
            auditHistory: [
              {
                id: `${rec.id}-ea-${rec.auditHistory.length + 1}`,
                timestamp: today,
                actor: "Sarah Jenkins",
                summary: `Expense updated (${formatGbp(payload.netAmount, true)} net + ${formatGbp(vatAmount, true)} VAT = ${formatGbp(grossAmount, true)} gross, ${payload.status}).`,
                previousSnapshot: prevSnapshot,
              },
              ...rec.auditHistory,
            ],
          };
        })
      );

      return { ok: true };
    },
    [expenseRecords, isDuplicatePaymentReference]
  );

  return (
    <FinanceStoreContext.Provider
      value={{
        rentRecords,
        payoutRecords,
        expenseRecords,
        createdInvoices,
        savedBankAccounts,
        isDuplicatePaymentReference,
        isDuplicateInvoiceReference,
        createInvoice,
        recordRentPayment,
        recordPayoutPayment,
        addExpense,
        updateExpense,
      }}
    >
      {children}
    </FinanceStoreContext.Provider>
  );
}

export function useFinanceStore() {
  const ctx = useContext(FinanceStoreContext);
  if (!ctx) {
    throw new Error("useFinanceStore must be used inside FinanceStoreProvider");
  }
  return ctx;
}
