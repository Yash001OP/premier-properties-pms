"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  CloudUpload,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Search,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/shared/state-views";
import { PermissionGate } from "@/components/shared/permission-gate";
import { usePermissions } from "@/hooks/use-permissions";
import {
  DocumentPreviewDialog,
  type PreviewDocumentData,
} from "@/features/properties/shared/document-preview-dialog";
import { triggerMockPdfDownload } from "@/features/properties/shared/download-helper";
import { useTenantsStore } from "@/features/tenants/context/tenants-store-context";
import { useLandlordsStore } from "@/features/landlords/context/landlords-store-context";
import { VerificationDocumentsSection } from "@/features/landlords/components/verification-documents-section";
import {
  PRIVATE_TENANCY_VERIFICATION_SLOTS,
  findLandlordForProperty,
  inferLandlordVerificationSlot,
  type LandlordDocumentRecord,
  type LandlordVerificationDocSlot,
} from "@/features/landlords/data/landlords-module-data";
import type {
  TenantDocumentCategory,
  TenantDocumentRecord,
} from "@/features/tenants/data/tenants-module-data";
import { cn } from "@/lib/utils";

type DocumentPillCategory =
  | "All Documents"
  | "ID & Supporting"
  | "Tenancy"
  | "Right to Rent"
  | "Other";

const DOCUMENT_CATEGORY_PILLS: DocumentPillCategory[] = [
  "All Documents",
  "ID & Supporting",
  "Tenancy",
  "Right to Rent",
  "Other",
];

const ACCEPTED_EXTS = [".pdf", ".jpg", ".jpeg", ".png"];
const MAX_BYTES = 10 * 1024 * 1024;

export function TenantDocumentsView({ tenantId }: { tenantId: string }) {
  const { can } = usePermissions();
  const canManagePrivateChecks = can("tenants:write") && can("files:write");
  const { getTenantById, uploadTenantDocument } = useTenantsStore();
  const {
    landlords,
    upsertVerificationDocument,
    removeLandlordDocument,
  } = useLandlordsStore();
  const tenant = getTenantById(tenantId);

  const [activePill, setActivePill] = useState<DocumentPillCategory>("All Documents");
  const [dropdownCategory, setDropdownCategory] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentData | null>(null);

  // Upload dialog state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadCategory, setUploadCategory] =
    useState<TenantDocumentCategory>("ID & Supporting");
  const [uploadAccess, setUploadAccess] = useState<
    "Confidential" | "Internal" | "Shared"
  >("Confidential");
  const [uploadError, setUploadError] = useState<string | null>(null);

  const documents = useMemo(() => tenant?.documents ?? [], [tenant?.documents]);

  const filteredDocuments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (activePill !== "All Documents") {
        if (activePill === "ID & Supporting") {
          if (doc.category !== "ID & Supporting" && doc.category !== "Supporting") {
            return false;
          }
        } else if (activePill === "Tenancy") {
          if (doc.category !== "Tenancy" && doc.category !== "Tenancy Agreement") {
            return false;
          }
        } else if (doc.category !== activePill) {
          return false;
        }
      }

      if (dropdownCategory !== "All") {
        if (dropdownCategory === "ID & Supporting") {
          if (doc.category !== "ID & Supporting" && doc.category !== "Supporting") {
            return false;
          }
        } else if (doc.category !== dropdownCategory) {
          return false;
        }
      }

      if (query) {
        const hay = `${doc.name} ${doc.category} ${doc.uploadedBy} ${doc.access}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }

      return true;
    });
  }, [documents, activePill, dropdownCategory, searchQuery]);

  if (!tenant) return null;

  const isPrivateTenancy = tenant.placement.tenantType === "Private";
  const linkedLandlord = isPrivateTenancy
    ? (tenant.placement.linkedLandlordId
        ? landlords.find((l) => l.id === tenant.placement.linkedLandlordId)
        : undefined) ??
      findLandlordForProperty(
        landlords,
        tenant.placement.propertyId,
        tenant.placement.propertyName
      ) ??
      landlords[0]
    : undefined;

  const privateCheckDocsBySlot: Partial<
    Record<LandlordVerificationDocSlot, LandlordDocumentRecord>
  > = {};
  if (linkedLandlord) {
    for (const doc of linkedLandlord.documents) {
      const slot = inferLandlordVerificationSlot(doc);
      if (slot && (slot === "PEP Search" || slot === "Sanctions Search") && !privateCheckDocsBySlot[slot]) {
        privateCheckDocsBySlot[slot] = doc;
      }
    }
  }

  const handleViewLandlordCheck = (doc: LandlordDocumentRecord) => {
    if (doc.previewUrl) {
      window.open(doc.previewUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPreviewDoc({
      name: doc.name,
      category: doc.category,
      fileSize: doc.fileSize,
      subtitle: `${linkedLandlord?.profile.fullName ?? "Landlord"} · ${tenant.tenantCode}`,
      metadata: [
        { label: "Document Name", value: doc.name },
        { label: "Category", value: doc.category },
        { label: "Linked Landlord", value: linkedLandlord?.profile.fullName ?? "—" },
        { label: "Uploaded Date", value: doc.uploadedDate },
      ],
    });
  };

  const handleDownloadLandlordCheck = (doc: LandlordDocumentRecord) => {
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
      `Landlord: ${linkedLandlord?.profile.fullName ?? "Landlord"}`,
      `Tenancy: ${tenant.profile.fullName} (${tenant.tenantCode})`,
      `Category: ${doc.category}`,
      `Uploaded Date: ${doc.uploadedDate}`,
    ]);
    toast.success(`Downloaded ${doc.name} (Mock preview)`);
  };

  const handleOpenPreview = (doc: TenantDocumentRecord) => {
    if (doc.previewUrl) {
      window.open(doc.previewUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPreviewDoc({
      name: doc.name,
      category: doc.category,
      fileSize: doc.fileSize,
      subtitle: `${tenant.profile.fullName} (${tenant.tenantCode})`,
      metadata: [
        { label: "Document Name", value: doc.name },
        { label: "Category", value: doc.category },
        { label: "Uploaded Date", value: doc.uploadedDate },
        { label: "Uploaded By", value: doc.uploadedBy },
        { label: "Access Level", value: doc.access },
      ],
    });
  };

  const handleDownloadDoc = (doc: TenantDocumentRecord) => {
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
      `Tenant: ${tenant.profile.fullName} (${tenant.tenantCode})`,
      `Category: ${doc.category}`,
      `Uploaded Date: ${doc.uploadedDate}`,
      `Uploaded By: ${doc.uploadedBy}`,
      `Access: ${doc.access}`,
    ]);
    toast.success(`Downloaded ${doc.name} (Mock preview)`);
  };

  const handleFileChange = (file: File | null) => {
    setUploadError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!ACCEPTED_EXTS.some((ext) => lower.endsWith(ext))) {
      setUploadError("Only PDF, JPG, or PNG files are supported.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setUploadError("File exceeds the 10 MB maximum upload limit.");
      return;
    }
    setSelectedFile(file);
  };

  const handleSubmitUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError("Please select a file to upload.");
      return;
    }
    const sizeLabel =
      selectedFile.size < 1024 * 1024
        ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB`
        : `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB`;

    uploadTenantDocument(tenant.id, {
      name: selectedFile.name,
      category: uploadCategory,
      access: uploadAccess,
      fileSize: sizeLabel,
    });
    setUploadOpen(false);
    setSelectedFile(null);
    setUploadError(null);
    toast.success(`Uploaded ${selectedFile.name} (Mock preview)`);
  };

  return (
    <div className="space-y-5">
      {isPrivateTenancy && linkedLandlord && (
        <VerificationDocumentsSection
          title="Private Tenancy Verification Checks (PEP & Sanctions)"
          subtitle="Shared with the linked landlord record to avoid duplicate verification files."
          slots={PRIVATE_TENANCY_VERIFICATION_SLOTS}
          mode="edit"
          stagedFiles={{}}
          existingBySlot={privateCheckDocsBySlot}
          canUpload={canManagePrivateChecks}
          canRemove={canManagePrivateChecks}
          onSelectFile={(slot, staged) => {
            upsertVerificationDocument(linkedLandlord.id, {
              slot,
              name: staged.file.name,
              fileSize: staged.fileSize,
              previewUrl: staged.previewUrl,
              file: staged.file,
              linkedTenancyId: tenant.id,
              notes: `Uploaded from Private Tenancy ${tenant.tenantCode}`,
            });
            toast.success(`${slot} saved to ${linkedLandlord.profile.fullName} & ${tenant.tenantCode}`);
          }}
          onClearStagedFile={() => {}}
          onMarkRemoveExisting={(slot) => {
            const existing = privateCheckDocsBySlot[slot];
            if (existing) {
              removeLandlordDocument(linkedLandlord.id, existing.id);
              toast.success(`${slot} removed`);
            }
          }}
          onViewExisting={handleViewLandlordCheck}
          onDownloadExisting={handleDownloadLandlordCheck}
          headerExtra={
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-3.5 py-2 text-xs">
              <span className="text-[#4B5563]">
                Associated Landlord:{" "}
                <strong className="text-[#102541]">
                  {linkedLandlord.profile.fullName} ({linkedLandlord.landlordCode})
                </strong>
              </span>
              <Link
                href={`/landlords/${linkedLandlord.id}`}
                className="inline-flex items-center gap-1 font-semibold text-[#102541] underline decoration-[#B8955C] underline-offset-2 hover:text-[#B8955C]"
              >
                Open Landlord Record
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>
          }
        />
      )}

      <div className="rounded-xl border border-[#E5E0D8] bg-white p-6 shadow-xs space-y-5">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5 text-[#111827]">
            <FileText className="h-6 w-6 text-[#1E242E]" aria-hidden="true" />
            <h2 className="text-xl font-bold">Documents</h2>
          </div>
          <p className="mt-1 text-sm text-[#6B7280]">
            Files linked to this tenant record.
          </p>
        </div>

        <PermissionGate permission="tenants:write">
          <Button
            type="button"
            onClick={() => {
              setSelectedFile(null);
              setUploadError(null);
              setUploadOpen(true);
            }}
            className="h-10 rounded-lg bg-[#102541] px-4 text-sm font-medium text-white hover:bg-[#19355B]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload Document
          </Button>
        </PermissionGate>
      </div>

      {/* Category Filter Pills */}
      <div
        role="tablist"
        aria-label="Document categories"
        className="flex flex-wrap items-center gap-2.5"
      >
        {DOCUMENT_CATEGORY_PILLS.map((pill) => {
          const isActive = activePill === pill;
          return (
            <button
              key={pill}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActivePill(pill)}
              className={cn(
                "rounded-md border px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                isActive
                  ? "border-[#102541] bg-[#102541] text-white"
                  : "border-[#E5E0D8] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
              )}
            >
              {pill}
            </button>
          );
        })}
      </div>

      {/* Search + Category Dropdown */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative w-full sm:max-w-[300px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A8F98]"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Search documents"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Documents...."
            className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white pl-9 pr-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
          />
        </div>

        <select
          aria-label="Filter by category"
          value={dropdownCategory}
          onChange={(e) => setDropdownCategory(e.target.value)}
          className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#4B5563] sm:w-[200px] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
        >
          <option value="All">Filter by Category</option>
          <option value="ID & Supporting">ID &amp; Supporting</option>
          <option value="Tenancy">Tenancy</option>
          <option value="Right to Rent">Right to Rent</option>
          <option value="Supporting">Supporting</option>
          <option value="Other">Other</option>
        </select>
      </div>

      {/* Documents Table */}
      {filteredDocuments.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No documents found"
          description="Try clearing your search or category filter, or upload a new document."
          action={
            <Button
              variant="outline"
              onClick={() => {
                setActivePill("All Documents");
                setDropdownCategory("All");
                setSearchQuery("");
              }}
            >
              Clear Filters
            </Button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#EEF0F4]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E8EDF3] bg-[#F7F8FA] text-[#111827]">
                <th className="px-4 py-3.5 font-semibold">Document Name</th>
                <th className="px-4 py-3.5 text-center font-semibold">Category</th>
                <th className="px-4 py-3.5 text-center font-semibold">Uploaded Date</th>
                <th className="px-4 py-3.5 text-center font-semibold">Uploaded By</th>
                <th className="px-4 py-3.5 text-center font-semibold">Access</th>
                <th className="px-4 py-3.5 text-center font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF0F4]">
              {filteredDocuments.map((doc) => (
                <tr key={doc.id} className="transition-colors hover:bg-[#FAF8F4]">
                  <td className="px-4 py-3.5 font-medium text-[#1E242E]">{doc.name}</td>
                  <td className="px-4 py-3.5 text-center text-[#252B35]">{doc.category}</td>
                  <td className="px-4 py-3.5 text-center text-[#252B35]">
                    {doc.uploadedDate}
                  </td>
                  <td className="px-4 py-3.5 text-center text-[#252B35]">
                    {doc.uploadedBy}
                  </td>
                  <td className="px-4 py-3.5 text-center text-[#252B35]">{doc.access}</td>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center justify-center gap-2.5 text-xs font-medium text-[#4B5563]">
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(doc)}
                        className="inline-flex items-center gap-1 transition-colors hover:text-[#102541] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        View
                      </button>
                      <span className="text-[#CBD5E1]" aria-hidden="true">
                        |
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDownloadDoc(doc)}
                        className="inline-flex items-center gap-1 transition-colors hover:text-[#102541] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Download
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Document Preview Dialog */}
      <DocumentPreviewDialog
        document={previewDoc}
        onOpenChange={(open) => !open && setPreviewDoc(null)}
      />

      {/* Upload Document Dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Upload Tenant Document</DialogTitle>
            <DialogDescription>
              Attach a supporting file to {tenant.profile.fullName} ({tenant.tenantCode}).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitUpload} className="space-y-4">
            <label
              htmlFor="tenant-doc-upload-input"
              className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#C9C1B4] bg-[#FAF8F4] px-4 py-6 text-center transition-colors hover:bg-[#F4EFE6] cursor-pointer"
            >
              <input
                id="tenant-doc-upload-input"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
              <CloudUpload className="h-7 w-7 text-[#102541]" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-[#1E242E]">
                {selectedFile ? selectedFile.name : "Click to choose a file"}
              </p>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                PDF, JPG or PNG (Max 10 MB)
              </p>
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="doc-category">Category</Label>
                <select
                  id="doc-category"
                  value={uploadCategory}
                  onChange={(e) =>
                    setUploadCategory(e.target.value as TenantDocumentCategory)
                  }
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                >
                  <option value="ID & Supporting">ID &amp; Supporting</option>
                  <option value="Tenancy">Tenancy</option>
                  <option value="Right to Rent">Right to Rent</option>
                  <option value="Supporting">Supporting</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="doc-access">Access Level</Label>
                <select
                  id="doc-access"
                  value={uploadAccess}
                  onChange={(e) =>
                    setUploadAccess(
                      e.target.value as "Confidential" | "Internal" | "Shared"
                    )
                  }
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                >
                  <option value="Confidential">Confidential</option>
                  <option value="Internal">Internal</option>
                  <option value="Shared">Shared</option>
                </select>
              </div>
            </div>

            {uploadError && (
              <p className="text-xs font-medium text-red-600">{uploadError}</p>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setUploadOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-[#102541] text-white hover:bg-[#19355B]"
              >
                Upload
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
}
