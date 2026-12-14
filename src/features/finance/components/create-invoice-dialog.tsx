"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Building2,
  Download,
  FileText,
  Landmark,
  Loader2,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useBranch } from "@/hooks/use-branch";
import { getBranchDisplayName } from "@/lib/branch-display";
import { IS_MOCK_MODE } from "@/lib/api-client";
import { canonicalPropertiesService } from "@/services/api/canonical-properties-service";
import type { RentableProperty } from "@/types/property-architecture";
import { useFinanceStore } from "@/features/finance/context/finance-store-context";
import { roundCurrency } from "@/features/finance/data/finance-module-data";
import {
  formatInvoiceGbp,
  getInvoiceBranchBrand,
  resolveInvoiceBranchId,
  type CreatedInvoiceRecord,
  type InvoiceBankDetails,
} from "@/features/finance/lib/invoice-branding";
import { downloadBrandedInvoicePdf } from "@/features/finance/lib/invoice-pdf-generator";
import { cn } from "@/lib/utils";

interface CreateInvoiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (invoice: CreatedInvoiceRecord) => void;
}

type FieldErrors = Partial<
  Record<
    | "invoiceDate"
    | "propertyId"
    | "reference"
    | "recipientName"
    | "recipientAddress"
    | "description"
    | "quantity"
    | "unitPrice"
    | "dueDate"
    | "savedBankAccountId"
    | "customAccountName"
    | "customBankName"
    | "customSortCode"
    | "customAccountNumber",
    string
  >
>;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return todayIso();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function generateSuggestedReference(existingCount: number): string {
  const year = new Date().getFullYear();
  return `INV-${year}-${String(1401 + existingCount).padStart(4, "0")}`;
}

export function CreateInvoiceDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateInvoiceDialogProps) {
  const { activeBranchId, canAccessBranch } = useBranch();
  const {
    createdInvoices,
    savedBankAccounts,
    isDuplicateInvoiceReference,
    createInvoice,
  } = useFinanceStore();

  // Existing canonical rentable properties loaded via canonicalPropertiesService (no duplicates)
  const [allProperties, setAllProperties] = useState<RentableProperty[]>([]);

  useEffect(() => {
    let active = true;
    const load = () => {
      canonicalPropertiesService.listProperties().then((list) => {
        if (active) setAllProperties(list);
      });
    };
    load();
    const unsub = canonicalPropertiesService.subscribe(load);
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const availableProperties = useMemo(() => {
    const scoped = allProperties.filter((p) => {
      if (!canAccessBranch(p.branchId)) return false;
      if (activeBranchId && activeBranchId !== "all" && p.branchId !== activeBranchId) {
        return false;
      }
      return p.portfolioStatus !== "Archived";
    });
    const source =
      scoped.length > 0
        ? scoped
        : allProperties.filter((p) => canAccessBranch(p.branchId));
    return [...source].sort((a, b) => a.code.localeCompare(b.code));
  }, [allProperties, activeBranchId, canAccessBranch]);

  const initialDate = todayIso();
  const [invoiceDate, setInvoiceDate] = useState(initialDate);
  const [dueDate, setDueDate] = useState(addDaysIso(initialDate, 14));
  const [propertyId, setPropertyId] = useState("");
  const [reference, setReference] = useState(() =>
    generateSuggestedReference(createdInvoices.length)
  );
  const [recipientName, setRecipientName] = useState("");
  const [recipientAddress, setRecipientAddress] = useState("");
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");

  // Bank details state
  const [bankMode, setBankMode] = useState<"saved" | "custom">("saved");
  const [savedBankAccountId, setSavedBankAccountId] = useState(
    savedBankAccounts[0]?.id ?? ""
  );
  const [customAccountName, setCustomAccountName] = useState("");
  const [customBankName, setCustomBankName] = useState("");
  const [customSortCode, setCustomSortCode] = useState("");
  const [customAccountNumber, setCustomAccountNumber] = useState("");
  const [customPaymentNote, setCustomPaymentNote] = useState("");
  const [saveCustomBankForSession, setSaveCustomBankForSession] = useState(false);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const selectedProperty = useMemo(
    () => availableProperties.find((p) => p.id === propertyId) ?? null,
    [availableProperties, propertyId]
  );

  // Branch branding automatically derived from the selected property (or active branch fallback)
  const resolvedBrand = useMemo(() => {
    if (selectedProperty) {
      return getInvoiceBranchBrand(selectedProperty.branchId, selectedProperty.branchName);
    }
    if (activeBranchId && activeBranchId !== "all") {
      return getInvoiceBranchBrand(activeBranchId);
    }
    return getInvoiceBranchBrand("br-east");
  }, [selectedProperty, activeBranchId]);

  const selectedSavedBank = useMemo(
    () => savedBankAccounts.find((b) => b.id === savedBankAccountId) ?? null,
    [savedBankAccounts, savedBankAccountId]
  );

  const parsedQty = Number(quantity);
  const parsedUnitPrice = Number(unitPrice);
  const calculatedTotal = useMemo(() => {
    if (
      !Number.isFinite(parsedQty) ||
      !Number.isFinite(parsedUnitPrice) ||
      parsedQty <= 0 ||
      parsedUnitPrice <= 0
    ) {
      return 0;
    }
    return roundCurrency(parsedQty * parsedUnitPrice);
  }, [parsedQty, parsedUnitPrice]);

  const resetForm = (nextCount: number) => {
    const today = todayIso();
    setInvoiceDate(today);
    setDueDate(addDaysIso(today, 14));
    setPropertyId("");
    setReference(generateSuggestedReference(nextCount));
    setRecipientName("");
    setRecipientAddress("");
    setDescription("");
    setQuantity("1");
    setUnitPrice("");
    setBankMode("saved");
    setSavedBankAccountId(savedBankAccounts[0]?.id ?? "");
    setCustomAccountName("");
    setCustomBankName("");
    setCustomSortCode("");
    setCustomAccountNumber("");
    setCustomPaymentNote("");
    setSaveCustomBankForSession(false);
    setErrors({});
    setFormError(null);
  };

  const handlePropertyChange = (nextPropertyId: string) => {
    setPropertyId(nextPropertyId);
    setErrors((prev) => ({ ...prev, propertyId: undefined }));

    // Auto-match saved bank account to the selected property's branch when in saved mode
    const prop = availableProperties.find((p) => p.id === nextPropertyId);
    if (prop && bankMode === "saved") {
      const branchId = resolveInvoiceBranchId(prop.branchId, prop.branchName);
      const matchingBank = savedBankAccounts.find((b) => b.branchId === branchId);
      if (matchingBank) {
        setSavedBankAccountId(matchingBank.id);
      }
    }
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};

    if (!invoiceDate.trim()) {
      next.invoiceDate = "Invoice date is required.";
    }
    if (!propertyId || !selectedProperty) {
      next.propertyId = "Please select a property address.";
    }
    if (!reference.trim()) {
      next.reference = "Invoice reference is required.";
    } else if (isDuplicateInvoiceReference(reference.trim())) {
      next.reference = `Reference "${reference.trim()}" already exists. Please use a unique reference.`;
    }
    if (!recipientName.trim()) {
      next.recipientName = "Recipient name (Invoice To – Name) is required.";
    }
    if (!recipientAddress.trim()) {
      next.recipientAddress = "Recipient address (Invoice To – Address) is required.";
    }
    if (!description.trim()) {
      next.description = "Invoice description is required.";
    }
    if (!quantity.trim() || !Number.isFinite(parsedQty) || parsedQty <= 0) {
      next.quantity = "Enter a valid positive quantity greater than 0.";
    }
    if (!unitPrice.trim() || !Number.isFinite(parsedUnitPrice) || parsedUnitPrice <= 0) {
      next.unitPrice = "Enter a valid positive unit price in GBP.";
    }
    if (!dueDate.trim()) {
      next.dueDate = "Due date is required.";
    } else if (invoiceDate && dueDate < invoiceDate) {
      next.dueDate = "Due date cannot be earlier than the invoice date.";
    }

    if (bankMode === "saved") {
      if (!selectedSavedBank) {
        next.savedBankAccountId = "Please select saved bank details.";
      }
    } else {
      if (!customAccountName.trim()) {
        next.customAccountName = "Account name is required.";
      }
      if (!customBankName.trim()) {
        next.customBankName = "Bank name is required.";
      }
      const sortDigits = customSortCode.replace(/\D/g, "");
      if (sortDigits.length !== 6) {
        next.customSortCode = "Enter a valid 6-digit UK sort code (e.g. 20-84-17).";
      }
      const acctDigits = customAccountNumber.replace(/\D/g, "");
      if (acctDigits.length !== 8) {
        next.customAccountNumber = "Enter a valid 8-digit UK account number.";
      }
    }

    return next;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const validationErrors = validate();
    setErrors(validationErrors);
    setFormError(null);

    if (Object.keys(validationErrors).length > 0 || !selectedProperty) {
      setFormError("Please review and complete all required fields highlighted below.");
      return;
    }

    const formattedSortCode = customSortCode
      .replace(/\D/g, "")
      .replace(/^(\d{2})(\d{2})(\d{2})$/, "$1-$2-$3");

    const bankDetails: InvoiceBankDetails =
      bankMode === "saved" && selectedSavedBank
        ? {
            source: "saved",
            savedAccountId: selectedSavedBank.id,
            label: selectedSavedBank.label,
            accountName: selectedSavedBank.accountName,
            bankName: selectedSavedBank.bankName,
            sortCode: selectedSavedBank.sortCode,
            accountNumber: selectedSavedBank.accountNumber,
          }
        : {
            source: "custom",
            label: `${customAccountName.trim()} (${customBankName.trim()})`,
            accountName: customAccountName.trim(),
            bankName: customBankName.trim(),
            sortCode: formattedSortCode,
            accountNumber: customAccountNumber.replace(/\D/g, ""),
            paymentNote: customPaymentNote.trim() || undefined,
          };

    setIsSaving(true);
    try {
      const result = await createInvoice({
        invoiceDate,
        dueDate,
        propertyId: selectedProperty.id,
        propertyCode: selectedProperty.code,
        propertyAddress: selectedProperty.title,
        branchId: selectedProperty.branchId,
        branchName: selectedProperty.branchName,
        reference: reference.trim(),
        recipientName: recipientName.trim(),
        recipientAddress: recipientAddress.trim(),
        description: description.trim(),
        quantity: parsedQty,
        unitPrice: parsedUnitPrice,
        bankDetails,
        saveCustomBankForSession,
      });

      if (!result.ok || !result.invoice) {
        setFormError(result.error ?? "Unable to save invoice.");
        return;
      }

      // Immediately generate and download the branch-branded PDF invoice
      const filename = downloadBrandedInvoicePdf(result.invoice);
      toast.success(
        result.invoice.persistenceMode === "api"
          ? `Invoice ${result.invoice.reference} saved & downloaded (${filename})`
          : `Invoice ${result.invoice.reference} created & downloaded (${filename}) — Session preview`
      );

      onCreated?.(result.invoice);
      resetForm(createdInvoices.length + 1);
      onOpenChange(false);
    } finally {
      setIsSaving(false);
    }
  };

  const selectClass =
    "flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#1E242E] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#B8955C]/30";

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isSaving) {
          setErrors({});
          setFormError(null);
        }
        if (nextOpen) {
          setReference((prev) =>
            prev.trim() && !isDuplicateInvoiceReference(prev)
              ? prev
              : generateSuggestedReference(createdInvoices.length)
          );
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto p-0">
        {/* Navy & Gold Header */}
        <DialogHeader className="border-b border-[#E5E0D8] bg-[#102541] px-6 py-5 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#B8955C]">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-white">
                Create Invoice
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs text-white/75">
                Generate a branch-branded GBP invoice and downloadable PDF.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-5 px-6 py-5">
          {/* Active Branch Branding Preview Strip */}
          <div
            className="flex flex-col gap-2 rounded-xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            style={{
              borderColor: `${resolvedBrand.accentHex}55`,
              backgroundColor: resolvedBrand.tintHex,
            }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                style={{ backgroundColor: resolvedBrand.primaryHex }}
                aria-hidden="true"
              >
                {resolvedBrand.logoKind === "aymont-peak" ? "A" : "P"}
              </span>
              <div>
                <p className="text-xs font-bold text-[#102541]">
                  PDF Branding: {resolvedBrand.displayName}
                </p>
                <p className="text-[11px] text-[#5C5346]">
                  {resolvedBrand.companyLegalName} · {resolvedBrand.officeAddressLine1}
                </p>
              </div>
            </div>
            <span
              className="inline-flex items-center gap-1 self-start rounded-full px-2.5 py-1 text-[11px] font-semibold text-white sm:self-auto"
              style={{ backgroundColor: resolvedBrand.primaryHex }}
            >
              <Building2 className="h-3 w-3" aria-hidden="true" />
              {selectedProperty ? "Auto-matched from property" : "Select property to confirm branch"}
            </span>
          </div>

          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {/* Row 1: Date, Due Date, Reference */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="inv-date" className="text-xs font-semibold text-[#1E242E]">
                Date <span className="text-red-600">*</span>
              </Label>
              <Input
                id="inv-date"
                type="date"
                value={invoiceDate}
                onChange={(e) => {
                  setInvoiceDate(e.target.value);
                  setErrors((prev) => ({ ...prev, invoiceDate: undefined }));
                }}
                aria-invalid={Boolean(errors.invoiceDate)}
              />
              {errors.invoiceDate && (
                <p className="text-xs text-red-600">{errors.invoiceDate}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="inv-due-date" className="text-xs font-semibold text-[#1E242E]">
                Due Date <span className="text-red-600">*</span>
              </Label>
              <Input
                id="inv-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  setErrors((prev) => ({ ...prev, dueDate: undefined }));
                }}
                aria-invalid={Boolean(errors.dueDate)}
              />
              {errors.dueDate && (
                <p className="text-xs text-red-600">{errors.dueDate}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="inv-reference" className="text-xs font-semibold text-[#1E242E]">
                Reference <span className="text-red-600">*</span>
              </Label>
              <Input
                id="inv-reference"
                placeholder="e.g. INV-2026-1401"
                value={reference}
                onChange={(e) => {
                  setReference(e.target.value);
                  setErrors((prev) => ({ ...prev, reference: undefined }));
                }}
                aria-invalid={Boolean(errors.reference)}
              />
              {errors.reference && (
                <p className="text-xs text-red-600">{errors.reference}</p>
              )}
            </div>
          </div>

          {/* Row 2: Property Address */}
          <div className="space-y-1.5">
            <Label htmlFor="inv-property" className="text-xs font-semibold text-[#1E242E]">
              Property Address <span className="text-red-600">*</span>
            </Label>
            <select
              id="inv-property"
              value={propertyId}
              onChange={(e) => handlePropertyChange(e.target.value)}
              className={cn(
                selectClass,
                errors.propertyId && "border-red-400 focus:border-red-500"
              )}
              aria-invalid={Boolean(errors.propertyId)}
            >
              <option value="">Select an existing property…</option>
              {availableProperties.map((prop) => (
                <option key={prop.id} value={prop.id}>
                  {prop.code} — {prop.title} (
                  {getBranchDisplayName(prop.branchId, prop.branchName)})
                </option>
              ))}
            </select>
            {errors.propertyId && (
              <p className="text-xs text-red-600">{errors.propertyId}</p>
            )}
          </div>

          {/* Row 3: Invoice To – Name & Address */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inv-to-name" className="text-xs font-semibold text-[#1E242E]">
                Invoice To – Name <span className="text-red-600">*</span>
              </Label>
              <Input
                id="inv-to-name"
                placeholder="e.g. London Borough of Newham / Sarah Patel"
                value={recipientName}
                onChange={(e) => {
                  setRecipientName(e.target.value);
                  setErrors((prev) => ({ ...prev, recipientName: undefined }));
                }}
                aria-invalid={Boolean(errors.recipientName)}
              />
              {errors.recipientName && (
                <p className="text-xs text-red-600">{errors.recipientName}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="inv-to-address" className="text-xs font-semibold text-[#1E242E]">
                Invoice To – Address <span className="text-red-600">*</span>
              </Label>
              <Textarea
                id="inv-to-address"
                rows={2}
                placeholder="Recipient billing address and postcode"
                value={recipientAddress}
                onChange={(e) => {
                  setRecipientAddress(e.target.value);
                  setErrors((prev) => ({ ...prev, recipientAddress: undefined }));
                }}
                aria-invalid={Boolean(errors.recipientAddress)}
              />
              {errors.recipientAddress && (
                <p className="text-xs text-red-600">{errors.recipientAddress}</p>
              )}
            </div>
          </div>

          {/* Row 4: Description */}
          <div className="space-y-1.5">
            <Label htmlFor="inv-description" className="text-xs font-semibold text-[#1E242E]">
              Description <span className="text-red-600">*</span>
            </Label>
            <Textarea
              id="inv-description"
              rows={3}
              placeholder="Describe the rent charge, management service, or works being invoiced…"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setErrors((prev) => ({ ...prev, description: undefined }));
              }}
              aria-invalid={Boolean(errors.description)}
            />
            {errors.description && (
              <p className="text-xs text-red-600">{errors.description}</p>
            )}
          </div>

          {/* Row 5: Quantity, Unit Price / Cost, Total Price (GBP) */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E5E0D8] bg-[#FAF8F4] p-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="inv-quantity" className="text-xs font-semibold text-[#1E242E]">
                Quantity <span className="text-red-600">*</span>
              </Label>
              <Input
                id="inv-quantity"
                type="number"
                min="0.01"
                step="any"
                placeholder="1"
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setErrors((prev) => ({ ...prev, quantity: undefined }));
                }}
                aria-invalid={Boolean(errors.quantity)}
              />
              {errors.quantity && (
                <p className="text-xs text-red-600">{errors.quantity}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="inv-unit-price" className="text-xs font-semibold text-[#1E242E]">
                Unit Price / Cost (GBP) <span className="text-red-600">*</span>
              </Label>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-semibold text-[#64748B]">
                  £
                </span>
                <Input
                  id="inv-unit-price"
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="0.00"
                  className="pl-7"
                  value={unitPrice}
                  onChange={(e) => {
                    setUnitPrice(e.target.value);
                    setErrors((prev) => ({ ...prev, unitPrice: undefined }));
                  }}
                  aria-invalid={Boolean(errors.unitPrice)}
                />
              </div>
              {errors.unitPrice && (
                <p className="text-xs text-red-600">{errors.unitPrice}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="inv-total-price" className="text-xs font-semibold text-[#1E242E]">
                Total Price (GBP)
              </Label>
              <div
                id="inv-total-price"
                aria-live="polite"
                className="flex h-10 items-center justify-between rounded-lg border border-[#102541]/25 bg-[#102541] px-3.5 text-sm font-bold text-white tabular-nums"
              >
                <span className="text-[11px] font-medium text-[#B8955C]">GBP</span>
                <span>{formatInvoiceGbp(calculatedTotal)}</span>
              </div>
              <p className="text-[11px] text-[#64748B]">
                Calculated automatically (Quantity × Unit Price)
              </p>
            </div>
          </div>

          {/* Row 6: Bank Details Section */}
          <div className="space-y-3 rounded-xl border border-[#E5E0D8] bg-white p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Landmark className="h-4 w-4 text-[#B8955C]" aria-hidden="true" />
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#102541]">
                    Bank Details <span className="text-red-600">*</span>
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Printed on the invoice for remittance — no bank account connection required.
                  </p>
                </div>
              </div>

              <div
                role="radiogroup"
                aria-label="Bank details source"
                className="inline-flex rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] p-0.5"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={bankMode === "saved"}
                  onClick={() => setBankMode("saved")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                    bankMode === "saved"
                      ? "bg-[#102541] text-white shadow-xs"
                      : "text-[#4B5563] hover:text-[#102541]"
                  )}
                >
                  Select existing
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={bankMode === "custom"}
                  onClick={() => setBankMode("custom")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                    bankMode === "custom"
                      ? "bg-[#102541] text-white shadow-xs"
                      : "text-[#4B5563] hover:text-[#102541]"
                  )}
                >
                  Enter new details
                </button>
              </div>
            </div>

            {bankMode === "saved" ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="inv-saved-bank" className="text-xs font-semibold text-[#1E242E]">
                    Saved Bank Account
                  </Label>
                  <select
                    id="inv-saved-bank"
                    value={savedBankAccountId}
                    onChange={(e) => {
                      setSavedBankAccountId(e.target.value);
                      setErrors((prev) => ({ ...prev, savedBankAccountId: undefined }));
                    }}
                    className={selectClass}
                  >
                    {savedBankAccounts.map((acct) => (
                      <option key={acct.id} value={acct.id}>
                        {acct.label} — {acct.bankName} ({acct.sortCode})
                      </option>
                    ))}
                  </select>
                  {errors.savedBankAccountId && (
                    <p className="text-xs text-red-600">{errors.savedBankAccountId}</p>
                  )}
                </div>

                {selectedSavedBank && (
                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-3.5 py-2.5 text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-[#64748B]">Account Name: </span>
                      <strong className="text-[#102541]">{selectedSavedBank.accountName}</strong>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Bank: </span>
                      <strong className="text-[#102541]">{selectedSavedBank.bankName}</strong>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Sort Code: </span>
                      <strong className="font-mono text-[#102541]">
                        {selectedSavedBank.sortCode}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Account Number: </span>
                      <strong className="font-mono text-[#102541]">
                        {selectedSavedBank.accountNumber}
                      </strong>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="inv-bank-acct-name" className="text-xs font-semibold text-[#1E242E]">
                      Account Name <span className="text-red-600">*</span>
                    </Label>
                    <Input
                      id="inv-bank-acct-name"
                      placeholder="e.g. Premier Properties Client Account"
                      value={customAccountName}
                      onChange={(e) => {
                        setCustomAccountName(e.target.value);
                        setErrors((prev) => ({ ...prev, customAccountName: undefined }));
                      }}
                      aria-invalid={Boolean(errors.customAccountName)}
                    />
                    {errors.customAccountName && (
                      <p className="text-xs text-red-600">{errors.customAccountName}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="inv-bank-name" className="text-xs font-semibold text-[#1E242E]">
                      Bank Name <span className="text-red-600">*</span>
                    </Label>
                    <Input
                      id="inv-bank-name"
                      placeholder="e.g. Barclays Bank UK PLC"
                      value={customBankName}
                      onChange={(e) => {
                        setCustomBankName(e.target.value);
                        setErrors((prev) => ({ ...prev, customBankName: undefined }));
                      }}
                      aria-invalid={Boolean(errors.customBankName)}
                    />
                    {errors.customBankName && (
                      <p className="text-xs text-red-600">{errors.customBankName}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="inv-bank-sort" className="text-xs font-semibold text-[#1E242E]">
                      Sort Code <span className="text-red-600">*</span>
                    </Label>
                    <Input
                      id="inv-bank-sort"
                      placeholder="20-84-17"
                      value={customSortCode}
                      onChange={(e) => {
                        setCustomSortCode(e.target.value);
                        setErrors((prev) => ({ ...prev, customSortCode: undefined }));
                      }}
                      aria-invalid={Boolean(errors.customSortCode)}
                    />
                    {errors.customSortCode && (
                      <p className="text-xs text-red-600">{errors.customSortCode}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="inv-bank-number" className="text-xs font-semibold text-[#1E242E]">
                      Account Number <span className="text-red-600">*</span>
                    </Label>
                    <Input
                      id="inv-bank-number"
                      placeholder="8 digits (e.g. 43829104)"
                      value={customAccountNumber}
                      onChange={(e) => {
                        setCustomAccountNumber(e.target.value);
                        setErrors((prev) => ({ ...prev, customAccountNumber: undefined }));
                      }}
                      aria-invalid={Boolean(errors.customAccountNumber)}
                    />
                    {errors.customAccountNumber && (
                      <p className="text-xs text-red-600">{errors.customAccountNumber}</p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="inv-bank-note" className="text-xs font-semibold text-[#1E242E]">
                    Payment Note (Optional)
                  </Label>
                  <Input
                    id="inv-bank-note"
                    placeholder="e.g. Please quote reference on BACS transfer"
                    value={customPaymentNote}
                    onChange={(e) => setCustomPaymentNote(e.target.value)}
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-[#4B5563] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveCustomBankForSession}
                    onChange={(e) => setSaveCustomBankForSession(e.target.checked)}
                    className="h-4 w-4 rounded border-[#DCD6CC] accent-[#102541]"
                  />
                  Keep these bank details available in the selector for this session
                </label>
              </div>
            )}
          </div>

          {IS_MOCK_MODE && (
            <p className="rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-3 py-2 text-[11px] text-[#5C5346]">
              <strong>Frontend Session Mode:</strong> The branded PDF downloads immediately and the
              invoice appears in the Finance page for this session. Database persistence requires the
              extended backend invoice fields documented for the API team.
            </p>
          )}

          <DialogFooter className="flex-col-reverse gap-2 border-t border-[#E5E0D8] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-[#4B5563]">
              Total Payable:{" "}
              <strong className="text-sm font-bold text-[#102541] tabular-nums">
                {formatInvoiceGbp(calculatedTotal)}
              </strong>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSaving}
                className="bg-[#102541] text-white hover:bg-[#1A3352]"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Saving…
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4 text-[#B8955C]" aria-hidden="true" />
                    Save &amp; Download PDF
                  </>
                )}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Prominent reusable "+ Create Invoice" button styled for the Premier Properties Finance header.
 */
export function CreateInvoiceButton({
  onClick,
  className,
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <Button
      type="button"
      onClick={onClick}
      className={cn(
        "h-9 rounded-lg bg-[#102541] px-4 text-xs font-semibold text-white shadow-xs hover:bg-[#1A3352] focus-visible:ring-2 focus-visible:ring-[#B8955C]",
        className
      )}
    >
      <Plus className="h-3.5 w-3.5 text-[#B8955C]" aria-hidden="true" />
      Create Invoice
    </Button>
  );
}
