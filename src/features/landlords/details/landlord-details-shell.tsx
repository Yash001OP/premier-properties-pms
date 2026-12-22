"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PermissionGate } from "@/components/shared/permission-gate";
import { usePermissions } from "@/hooks/use-permissions";
import {
  DocumentPreviewDialog,
  type PreviewDocumentData,
} from "@/features/properties/shared/document-preview-dialog";
import { triggerMockPdfDownload } from "@/features/properties/shared/download-helper";
import { VerificationDocumentsSection, type VerificationDocumentsDraftMap } from "@/features/landlords/components/verification-documents-section";
import { useLandlordsStore } from "@/features/landlords/context/landlords-store-context";
import {
  LANDLORD_BRANCHES,
  LANDLORD_VERIFICATION_SLOTS,
  inferLandlordVerificationSlot,
  type LandlordBranch,
  type LandlordDocumentRecord,
  type LandlordEntityType,
  type LandlordRecordStatus,
  type LandlordVerificationDocSlot,
} from "@/features/landlords/data/landlords-module-data";
import { cn } from "@/lib/utils";

export function LandlordDetailsShell({ landlordId }: { landlordId: string }) {
  const pathname = usePathname();
  const { can } = usePermissions();
  const canManageFiles = can("files:write");
  const {
    getLandlordById,
    landlordsReady,
    updateLandlord,
    upsertVerificationDocument,
    removeLandlordDocument,
  } = useLandlordsStore();
  const landlord = getLandlordById(landlordId);

  const [editOpen, setEditOpen] = useState(false);
  const [editVerificationDrafts, setEditVerificationDrafts] =
    useState<VerificationDocumentsDraftMap>({});
  const [editRemovedSlots, setEditRemovedSlots] = useState<
    Partial<Record<LandlordVerificationDocSlot, boolean>>
  >({});
  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentData | null>(null);
  const [formState, setFormState] = useState({
    landlordType: (landlord?.profile.landlordType ?? "Individual") as LandlordEntityType,
    fullName: landlord?.profile.fullName ?? "",
    companyRegistrationNumber: landlord?.profile.companyRegistrationNumber ?? "",
    primaryContactName: landlord?.profile.primaryContactName ?? "",
    email: landlord?.profile.email ?? "",
    phone: landlord?.profile.phone ?? "",
    addressLine1: landlord?.profile.address.line1 ?? "",
    addressLine2: landlord?.profile.address.line2 ?? "",
    townCity: landlord?.profile.address.townCity ?? "",
    postcode: landlord?.profile.address.postcode ?? "",
    branch: (landlord?.branch ?? "London") as LandlordBranch,
    status: (landlord?.status ?? "Active") as LandlordRecordStatus,
    bankName: landlord?.bankDetails.bankName ?? "",
    accountHolder: landlord?.bankDetails.accountHolder ?? "",
  });

  if (!landlordsReady) {
    return <p className="text-sm text-[#6B7280]">Loading landlord...</p>;
  }
  if (!landlord) {
    return <p className="text-sm text-[#6B7280]">Landlord not found.</p>;
  }

  const baseHref = `/landlords/${landlord.id}`;
  const tabs = [
    { label: "Overview", href: baseHref, exact: true },
    { label: "Documents", href: `${baseHref}/documents`, exact: false },
  ];

  const existingVerificationBySlot: Partial<
    Record<LandlordVerificationDocSlot, LandlordDocumentRecord>
  > = {};
  for (const doc of landlord.documents) {
    const slot = inferLandlordVerificationSlot(doc);
    if (slot && !existingVerificationBySlot[slot]) {
      existingVerificationBySlot[slot] = doc;
    }
  }

  const handleOpenEdit = () => {
    setFormState({
      landlordType: landlord.profile.landlordType,
      fullName: landlord.profile.fullName,
      companyRegistrationNumber: landlord.profile.companyRegistrationNumber ?? "",
      primaryContactName: landlord.profile.primaryContactName ?? "",
      email: landlord.profile.email,
      phone: landlord.profile.phone,
      addressLine1: landlord.profile.address.line1,
      addressLine2: landlord.profile.address.line2 ?? "",
      townCity: landlord.profile.address.townCity,
      postcode: landlord.profile.address.postcode,
      branch: landlord.branch,
      status: landlord.status,
      bankName: landlord.bankDetails.bankName,
      accountHolder: landlord.bankDetails.accountHolder,
    });
    setEditVerificationDrafts({});
    setEditRemovedSlots({});
    setEditOpen(true);
  };

  const handleViewVerificationDoc = (doc: LandlordDocumentRecord) => {
    if (doc.previewUrl) {
      window.open(doc.previewUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPreviewDoc({
      name: doc.name,
      category: doc.category,
      fileSize: doc.fileSize,
      subtitle: `${landlord.profile.fullName} (${landlord.landlordCode})`,
      metadata: [
        { label: "Document Name", value: doc.name },
        { label: "Category", value: doc.category },
        { label: "Uploaded Date", value: doc.uploadedDate },
        { label: "Uploaded By", value: doc.uploadedBy },
      ],
    });
  };

  const handleDownloadVerificationDoc = (doc: LandlordDocumentRecord) => {
    if (doc.previewUrl) {
      const link = document.createElement("a");
      link.href = doc.previewUrl;
      link.download = doc.name;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Downloaded ${doc.name}`);
      return;
    }
    triggerMockPdfDownload(doc.name, doc.name, [
      `Landlord: ${landlord.profile.fullName} (${landlord.landlordCode})`,
      `Category: ${doc.category}`,
      `Uploaded Date: ${doc.uploadedDate}`,
    ]);
    toast.success(`Downloaded ${doc.name} (Mock preview)`);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.fullName.trim() || !formState.email.trim()) {
      toast.error("Name and email address are required");
      return;
    }
    updateLandlord(landlord.id, formState);

    let docChanges = 0;
    if (canManageFiles) {
      for (const slot of LANDLORD_VERIFICATION_SLOTS) {
        const staged = editVerificationDrafts[slot];
        const existing = existingVerificationBySlot[slot];
        if (staged) {
          upsertVerificationDocument(landlord.id, {
            slot,
            name: staged.file.name,
            fileSize: staged.fileSize,
            previewUrl: staged.previewUrl,
            file: staged.file,
          });
          docChanges += 1;
        } else if (editRemovedSlots[slot] && existing) {
          removeLandlordDocument(landlord.id, existing.id);
          docChanges += 1;
        }
      }
    }

    setEditVerificationDrafts({});
    setEditRemovedSlots({});
    setEditOpen(false);
    const docNote =
      docChanges > 0
        ? ` and updated ${docChanges} verification document${docChanges > 1 ? "s" : ""}`
        : "";
    toast.success(`Landlord profile updated${docNote}`);
  };

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
        <Link
          href="/landlords"
          className="inline-flex items-center gap-1 text-[#6B7280] transition-colors hover:text-[#102541]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Landlords
        </Link>
        <span className="text-[#9CA3AF]">/</span>
        <span className="font-semibold text-[#1E242E]">Landlord Details</span>
      </nav>

      {/* Landlord Identity Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight text-[#1E242E]">
            {landlord.profile.fullName}
          </h1>
          <div className="flex flex-wrap items-center gap-2.5 text-sm text-[#4B5563]">
            <span>Landlord ID: {landlord.landlordCode}</span>
            <span className="h-4 w-px bg-[#C9C1B4]" aria-hidden="true" />
            <span
              className={cn(
                "inline-flex items-center gap-1.5 font-medium",
                landlord.status === "Active" ? "text-[#15803D]" : "text-[#6B7280]"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  landlord.status === "Active" ? "bg-[#15803D]" : "bg-[#6B7280]"
                )}
                aria-hidden="true"
              />
              {landlord.status}
            </span>
          </div>
        </div>

        <PermissionGate permission="landlords:write">
          <Button
            type="button"
            onClick={handleOpenEdit}
            className="h-10 rounded-lg bg-[#B8955C] px-4 text-sm font-medium text-white shadow-xs hover:bg-[#A6834B]"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            Edit Landlord
          </Button>
        </PermissionGate>
      </div>

      {/* Section Tabs */}
      <nav
        aria-label="Landlord detail sections"
        className="flex flex-wrap items-center gap-2.5 pt-1"
      >
        {tabs.map((tab) => {
          const isActive = tab.exact
            ? pathname === tab.href || pathname === `/landlords/${landlordId}`
            : pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.label}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "rounded-md border px-4 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "border-[#102541] bg-[#102541] text-white shadow-xs"
                  : "border-[#94A3B8]/60 bg-white text-[#1E242E] hover:bg-[#FAF8F4]"
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      {/* Edit Landlord Modal */}
      <Dialog
        open={editOpen}
        onOpenChange={(nextOpen) => {
          setEditOpen(nextOpen);
          if (!nextOpen) {
            setEditVerificationDrafts({});
            setEditRemovedSlots({});
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Landlord</DialogTitle>
            <DialogDescription>
              Update contact details, address, status, or payout bank name for{" "}
              {landlord.landlordCode}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="edit-ll-name">
                  {formState.landlordType === "Company" ? "Company Name" : "Full Name"}
                </Label>
                <Input
                  id="edit-ll-name"
                  required
                  value={formState.fullName}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, fullName: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-ll-email">Email</Label>
                <Input
                  id="edit-ll-email"
                  type="email"
                  required
                  value={formState.email}
                  onChange={(e) => setFormState((s) => ({ ...s, email: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-ll-phone">Phone</Label>
                <Input
                  id="edit-ll-phone"
                  required
                  value={formState.phone}
                  onChange={(e) => setFormState((s) => ({ ...s, phone: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="edit-ll-addr1">Address Line 1</Label>
                <Input
                  id="edit-ll-addr1"
                  required
                  value={formState.addressLine1}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, addressLine1: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-ll-town">Town / City</Label>
                <Input
                  id="edit-ll-town"
                  value={formState.townCity}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, townCity: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-ll-postcode">Postcode</Label>
                <Input
                  id="edit-ll-postcode"
                  value={formState.postcode}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, postcode: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-ll-branch">Branch</Label>
                <select
                  id="edit-ll-branch"
                  value={formState.branch}
                  onChange={(e) =>
                    setFormState((s) => ({
                      ...s,
                      branch: e.target.value as LandlordBranch,
                    }))
                  }
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                >
                  {LANDLORD_BRANCHES.map((branch) => (
                    <option key={branch} value={branch}>
                      {branch}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-ll-status">Status</Label>
                <select
                  id="edit-ll-status"
                  value={formState.status}
                  onChange={(e) =>
                    setFormState((s) => ({
                      ...s,
                      status: e.target.value as LandlordRecordStatus,
                    }))
                  }
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                >
                  <option value="Active">Active</option>
                  <option value="Archived">Archived</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-ll-bank">Bank Name</Label>
                <Input
                  id="edit-ll-bank"
                  value={formState.bankName}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, bankName: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-ll-holder">Account Holder</Label>
                <Input
                  id="edit-ll-holder"
                  value={formState.accountHolder}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, accountHolder: e.target.value }))
                  }
                />
              </div>
            </div>

            <VerificationDocumentsSection
              title="Landlord Verification Documents"
              subtitle="Upload, replace, view, download, or remove KYC, ownership, PEP, and sanctions checks."
              slots={LANDLORD_VERIFICATION_SLOTS}
              mode="edit"
              stagedFiles={editVerificationDrafts}
              existingBySlot={existingVerificationBySlot}
              removedSlots={editRemovedSlots}
              canUpload={canManageFiles}
              canRemove={canManageFiles}
              onSelectFile={(slot, staged) => {
                setEditVerificationDrafts((prev) => ({ ...prev, [slot]: staged }));
                setEditRemovedSlots((prev) => ({ ...prev, [slot]: false }));
              }}
              onClearStagedFile={(slot) =>
                setEditVerificationDrafts((prev) => {
                  const next = { ...prev };
                  delete next[slot];
                  return next;
                })
              }
              onMarkRemoveExisting={(slot) =>
                setEditRemovedSlots((prev) => ({ ...prev, [slot]: true }))
              }
              onUndoRemoveExisting={(slot) =>
                setEditRemovedSlots((prev) => ({ ...prev, [slot]: false }))
              }
              onViewExisting={handleViewVerificationDoc}
              onDownloadExisting={handleDownloadVerificationDoc}
              className="bg-[#FAF8F4]/40 p-4"
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-[#102541] text-white hover:bg-[#19355B]"
              >
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <DocumentPreviewDialog
        document={previewDoc}
        onOpenChange={(open) => !open && setPreviewDoc(null)}
      />
    </div>
  );
}
