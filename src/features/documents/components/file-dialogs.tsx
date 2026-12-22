"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Download,
  ExternalLink,
  FileImage,
  FileText,
  Lock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  MultiDocumentUpload,
  type StagedDocumentItem,
} from "@/components/forms/multi-document-upload";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  triggerMockPdfDownload,
  triggerUrlFileDownload,
} from "@/features/properties/shared/download-helper";
import { IS_MOCK_MODE } from "@/lib/api-client";
import { resolveCrossModulePropertyLink } from "@/features/properties/shared/resolve-property-link";
import { SafePropertyLink } from "@/features/properties/shared/safe-property-link";
import {
  ACCESS_PERMISSION_OPTIONS,
  FILES_BRANCHES,
  FILES_LANDLORD_OPTIONS,
  FILES_MAINTENANCE_OPTIONS,
  FILES_PROPERTY_CATALOG,
  FILES_TENANT_OPTIONS,
  LINKED_RECORD_TYPES,
  MANAGED_FILE_TYPES,
  TEMPLATE_CATEGORIES,
  type FileRepositoryRecord,
  type FilesBranch,
  type LinkedRecordType,
  type ManagedFileType,
  type TemplateCategory,
} from "@/features/documents/data/files-notifications-data";
import type {
  UploadFilePayload,
  UpsertTemplatePayload,
} from "@/features/documents/context/files-notifications-context";
import { cn } from "@/lib/utils";

const ACCEPTED_FILE_EXTS = [".pdf", ".jpg", ".jpeg", ".png", ".docx", ".xlsx"];
const MAX_BYTES = 20 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function detectExt(name: string): FileRepositoryRecord["extension"] {
  const lower = name.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "JPG";
  if (lower.endsWith(".png")) return "PNG";
  if (lower.endsWith(".docx")) return "DOCX";
  if (lower.endsWith(".xlsx")) return "XLSX";
  return "PDF";
}

function validatePickedFile(file: File | null): string | null {
  if (!file) return "Please select a file.";
  const lower = file.name.toLowerCase();
  if (!ACCEPTED_FILE_EXTS.some((ext) => lower.endsWith(ext))) {
    return "Unsupported format. Allowed: PDF, JPG, PNG, DOCX, XLSX.";
  }
  if (file.size > MAX_BYTES) {
    return "File exceeds the 20 MB upload limit.";
  }
  return null;
}

const selectClass =
  "flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15";

interface StagedRepoUploadItem extends StagedDocumentItem {
  documentName: string;
  managedFileType: ManagedFileType;
}

/* -------------------------------------------------------------------------- */
/* 1. Upload File Dialog (Supports Single & Multi-File Batch Uploads)          */
/* -------------------------------------------------------------------------- */
export function FileUploadDialog({
  open,
  onOpenChange,
  onUpload,
  allowedBranches,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpload: (payload: UploadFilePayload) => void;
  allowedBranches?: FilesBranch[];
}) {
  const selectableBranches: readonly FilesBranch[] =
    allowedBranches && allowedBranches.length > 0 ? allowedBranches : FILES_BRANCHES;

  const selectableProperties = useMemo(
    () =>
      FILES_PROPERTY_CATALOG.filter((p) =>
        selectableBranches.includes(p.branch)
      ),
    [selectableBranches]
  );

  const [stagedFiles, setStagedFiles] = useState<StagedRepoUploadItem[]>([]);
  const [defaultFileType, setDefaultFileType] = useState<ManagedFileType>("Certificate");
  const [linkedType, setLinkedType] = useState<LinkedRecordType>("Property");
  const [propertyId, setPropertyId] = useState(
    selectableProperties[0]?.propertyId ?? FILES_PROPERTY_CATALOG[0].propertyId
  );
  const [unitName, setUnitName] = useState("");
  const [tenantId, setTenantId] = useState(FILES_TENANT_OPTIONS[0].id);
  const [landlordId, setLandlordId] = useState(FILES_LANDLORD_OPTIONS[0].id);
  const [maintenanceJobId, setMaintenanceJobId] = useState(
    FILES_MAINTENANCE_OPTIONS[0].id
  );
  const [branch, setBranch] = useState<FilesBranch>(selectableBranches[0]);
  const [accessRoles, setAccessRoles] = useState<string[]>(["Authorised Users"]);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [uploadResults, setUploadResults] = useState<
    Array<{ fileName: string; ok: boolean; message: string }>
  >([]);

  const effectiveBranch: FilesBranch = selectableBranches.includes(branch)
    ? branch
    : selectableBranches[0];

  const selectedProperty = useMemo(
    () =>
      selectableProperties.find((p) => p.propertyId === propertyId) ??
      selectableProperties[0] ??
      FILES_PROPERTY_CATALOG[0],
    [selectableProperties, propertyId]
  );

  const toggleRole = (role: string) => {
    setAccessRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const resetForm = () => {
    setStagedFiles([]);
    setDefaultFileType("Certificate");
    setLinkedType("Property");
    setUnitName("");
    setNotes("");
    setAccessRoles(["Authorised Users"]);
    setError(null);
    setUploadResults([]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (stagedFiles.length === 0) {
      setError("Please select one or more files to upload.");
      return;
    }
    if (accessRoles.length === 0) {
      setError("Select at least one access permission role.");
      return;
    }

    let linkedLabel = "—";
    let linkedHref: string | undefined;
    let tenantName: string | undefined;
    let landlordName: string | undefined;

    if (linkedType === "Property") {
      linkedLabel = `Property: ${selectedProperty.propertyName}`;
      const resolved = resolveCrossModulePropertyLink({
        propertyName: selectedProperty.propertyName,
      });
      linkedHref = resolved.resolved ? resolved.href : undefined;
    } else if (linkedType === "Unit") {
      linkedLabel = `Unit: ${selectedProperty.propertyName} / ${unitName || selectedProperty.units[0]}`;
      const resolved = resolveCrossModulePropertyLink({
        propertyName: selectedProperty.propertyName,
      });
      linkedHref = resolved.resolved ? resolved.href : undefined;
    } else if (linkedType === "Tenant") {
      const t =
        FILES_TENANT_OPTIONS.find((item) => item.id === tenantId) ??
        FILES_TENANT_OPTIONS[0];
      tenantName = t.name;
      linkedLabel = `Tenant: ${t.name}`;
      linkedHref = `/tenants/${t.id}`;
    } else if (linkedType === "Landlord") {
      const l =
        FILES_LANDLORD_OPTIONS.find((item) => item.id === landlordId) ??
        FILES_LANDLORD_OPTIONS[0];
      landlordName = l.name;
      linkedLabel = `Landlord: ${l.name}`;
      linkedHref = `/landlords/${l.id}`;
    } else if (linkedType === "Maintenance Job") {
      linkedLabel = `Maintenance: ${maintenanceJobId.toUpperCase()}`;
      linkedHref = `/maintenance/${maintenanceJobId}`;
    } else if (linkedType === "Contractor") {
      linkedLabel = "Contractor: FixRight Maintenance Ltd";
      linkedHref = "/finance/contractors";
    }

    const results: Array<{ fileName: string; ok: boolean; message: string }> = [];
    const failedIds = new Set<string>();
    const seenNames = new Set<string>();
    let uploadedCount = 0;

    for (const item of stagedFiles) {
      const cleanName = item.documentName.trim();
      if (!cleanName) {
        results.push({
          fileName: item.fileName,
          ok: false,
          message: "Document name is required.",
        });
        failedIds.add(item.id);
        continue;
      }

      const dedupeKey = `${cleanName.toLowerCase()}::${item.managedFileType.toLowerCase()}`;
      if (seenNames.has(dedupeKey)) {
        results.push({
          fileName: cleanName,
          ok: false,
          message: "Skipped — duplicate name and type within this upload batch.",
        });
        failedIds.add(item.id);
        continue;
      }
      seenNames.add(dedupeKey);

      const ext = detectExt(item.file.name);
      const isImage = ext === "JPG" || ext === "PNG";
      const previewUrl = isImage ? URL.createObjectURL(item.file) : undefined;

      onUpload({
        fileName: cleanName,
        extension: ext,
        fileSize: item.fileSize,
        fileType: item.managedFileType,
        linkedType,
        linkedLabel,
        linkedHref,
        propertyId:
          linkedType === "Property" || linkedType === "Unit"
            ? selectedProperty.propertyId
            : undefined,
        propertyName:
          linkedType === "Property" || linkedType === "Unit"
            ? selectedProperty.propertyName
            : undefined,
        unitName: linkedType === "Unit" ? unitName || selectedProperty.units[0] : undefined,
        tenantName,
        landlordName,
        maintenanceJobId: linkedType === "Maintenance Job" ? maintenanceJobId : undefined,
        branch: effectiveBranch,
        accessRoles,
        notes,
        previewUrl,
        file: item.file,
      });

      uploadedCount += 1;
      results.push({
        fileName: cleanName,
        ok: true,
        message: `Added as ${item.managedFileType} (${effectiveBranch}) — temporary browser session preview.`,
      });
    }

    setUploadResults(results);
    setStagedFiles((prev) => prev.filter((item) => failedIds.has(item.id)));

    if (uploadedCount > 0 && failedIds.size === 0) {
      toast.success(
        `${uploadedCount} ${uploadedCount === 1 ? "file" : "files"} added to Files & Templates (Temporary browser session preview)`
      );
    } else if (uploadedCount > 0) {
      toast.warning(`${uploadedCount} added, ${failedIds.size} require attention.`);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) resetForm();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Upload Files &amp; Certificates</DialogTitle>
          <DialogDescription>
            Select multiple documents or certificates together, or add them individually. Stored
            in temporary browser session preview only (not permanently uploaded to server storage).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="uf-file-type">Default Category for Added Files</Label>
              <select
                id="uf-file-type"
                value={defaultFileType}
                onChange={(e) => setDefaultFileType(e.target.value as ManagedFileType)}
                className={selectClass}
              >
                {MANAGED_FILE_TYPES.filter((t) => t !== "Template").map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="uf-linked-type">Linked Record Type *</Label>
              <select
                id="uf-linked-type"
                value={linkedType}
                onChange={(e) => setLinkedType(e.target.value as LinkedRecordType)}
                className={selectClass}
              >
                {LINKED_RECORD_TYPES.map((lt) => (
                  <option key={lt} value={lt}>
                    {lt}
                  </option>
                ))}
              </select>
            </div>

            {/* Conditional Property & Unit Dropdowns */}
            {(linkedType === "Property" || linkedType === "Unit") && (
              <>
                <div className="space-y-1">
                  <Label htmlFor="uf-property">Property *</Label>
                  <select
                    id="uf-property"
                    value={selectedProperty.propertyId}
                    onChange={(e) => {
                      const nextProp = selectableProperties.find(
                        (p) => p.propertyId === e.target.value
                      );
                      setPropertyId(e.target.value);
                      setUnitName("");
                      if (nextProp && selectableBranches.includes(nextProp.branch)) {
                        setBranch(nextProp.branch);
                      }
                    }}
                    className={selectClass}
                  >
                    {selectableProperties.map((p) => (
                      <option key={p.propertyId} value={p.propertyId}>
                        {p.propertyName}
                      </option>
                    ))}
                  </select>
                </div>

                {linkedType === "Unit" && (
                  <div className="space-y-1">
                    <Label htmlFor="uf-unit">Unit *</Label>
                    <select
                      id="uf-unit"
                      value={unitName || selectedProperty.units[0]}
                      onChange={(e) => setUnitName(e.target.value)}
                      className={selectClass}
                    >
                      {selectedProperty.units.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}

            {/* Conditional Tenant */}
            {linkedType === "Tenant" && (
              <div className="space-y-1">
                <Label htmlFor="uf-tenant">Tenant *</Label>
                <select
                  id="uf-tenant"
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  className={selectClass}
                >
                  {FILES_TENANT_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Conditional Landlord */}
            {linkedType === "Landlord" && (
              <div className="space-y-1">
                <Label htmlFor="uf-landlord">Landlord *</Label>
                <select
                  id="uf-landlord"
                  value={landlordId}
                  onChange={(e) => setLandlordId(e.target.value)}
                  className={selectClass}
                >
                  {FILES_LANDLORD_OPTIONS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Conditional Maintenance Job */}
            {linkedType === "Maintenance Job" && (
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="uf-job">Maintenance Job *</Label>
                <select
                  id="uf-job"
                  value={maintenanceJobId}
                  onChange={(e) => setMaintenanceJobId(e.target.value)}
                  className={selectClass}
                >
                  {FILES_MAINTENANCE_OPTIONS.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="uf-branch">Branch *</Label>
              <select
                id="uf-branch"
                value={effectiveBranch}
                disabled={selectableBranches.length <= 1}
                onChange={(e) => setBranch(e.target.value as FilesBranch)}
                className={cn(
                  selectClass,
                  selectableBranches.length <= 1 && "bg-[#FAF8F4] cursor-not-allowed"
                )}
              >
                {selectableBranches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <MultiDocumentUpload
            id="repo-upload-file"
            items={stagedFiles}
            acceptedExtensions={ACCEPTED_FILE_EXTS}
            maxSizeBytes={MAX_BYTES}
            onAddItems={(newItems) => {
              setError(null);
              setUploadResults([]);
              setStagedFiles((prev) => [
                ...prev,
                ...newItems.map((item) => ({
                  ...item,
                  documentName: item.fileName,
                  managedFileType: defaultFileType,
                })),
              ]);
            }}
            onRemoveItem={(id) =>
              setStagedFiles((prev) => prev.filter((item) => item.id !== id))
            }
            renderItemControls={(item) => {
              const entry = stagedFiles.find((f) => f.id === item.id);
              if (!entry) return null;
              return (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={`rname-${item.id}`} className="text-[11px]">
                      Document Name *
                    </Label>
                    <Input
                      id={`rname-${item.id}`}
                      value={entry.documentName}
                      onChange={(e) =>
                        setStagedFiles((prev) =>
                          prev.map((f) =>
                            f.id === item.id ? { ...f, documentName: e.target.value } : f
                          )
                        )
                      }
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`rtype-${item.id}`} className="text-[11px]">
                      Category / File Type *
                    </Label>
                    <select
                      id={`rtype-${item.id}`}
                      value={entry.managedFileType}
                      onChange={(e) =>
                        setStagedFiles((prev) =>
                          prev.map((f) =>
                            f.id === item.id
                              ? { ...f, managedFileType: e.target.value as ManagedFileType }
                              : f
                          )
                        )
                      }
                      className="flex h-9 w-full rounded-md border border-[#DCD6CC] bg-white px-2.5 text-xs text-[#252B35]"
                    >
                      {MANAGED_FILE_TYPES.filter((t) => t !== "Template").map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            }}
          />

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {/* Access Permissions */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Access Permissions *</Label>
              <div className="flex flex-wrap gap-2">
                {ACCESS_PERMISSION_OPTIONS.map((role) => {
                  const active = accessRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => toggleRole(role)}
                      className={cn(
                        "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                        active
                          ? "border-[#102541] bg-[#102541] text-white"
                          : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                      )}
                    >
                      {role}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="uf-notes">Notes (Optional)</Label>
              <textarea
                id="uf-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add context or reference notes for this document..."
                className="w-full rounded-lg border border-[#DCD6CC] bg-white px-3 py-2 text-sm text-[#252B35] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
              />
            </div>
          </div>

          {uploadResults.length > 0 && (
            <div className="space-y-1.5 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] p-3 text-xs">
              <p className="font-semibold text-[#102541]">Upload Session Results</p>
              {uploadResults.map((res, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  {res.ok ? (
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803D]"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B91C1C]"
                      aria-hidden="true"
                    />
                  )}
                  <span className={res.ok ? "text-[#15803D]" : "text-[#B91C1C]"}>
                    <strong>{res.fileName}:</strong> {res.message}
                  </span>
                </div>
              ))}
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-[#DC2626]">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
            <Button
              type="submit"
              disabled={stagedFiles.length === 0}
              className="bg-[#102541] text-white hover:bg-[#19355B]"
            >
              Upload{" "}
              {stagedFiles.length > 0
                ? `${stagedFiles.length} ${stagedFiles.length === 1 ? "File" : "Files"}`
                : "Files"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Add / Edit Template Dialog                                               */
/* -------------------------------------------------------------------------- */
export function AddTemplateDialog({
  open,
  onOpenChange,
  editingTemplate,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingTemplate?: FileRepositoryRecord | null;
  onSave: (payload: UpsertTemplatePayload, editingId?: string) => void;
}) {
  const [templateName, setTemplateName] = useState(
    editingTemplate?.fileName.replace(/\.[^.]+$/, "") ?? ""
  );
  const [templateCategory, setTemplateCategory] = useState<TemplateCategory>(
    editingTemplate?.templateCategory ?? "Tenancy Agreement"
  );
  const [description, setDescription] = useState(
    editingTemplate?.templateDescription ?? editingTemplate?.notes ?? ""
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [branch, setBranch] = useState<FilesBranch>(
    editingTemplate?.branch ?? "Premier Properties Stratford"
  );
  const [accessRoles, setAccessRoles] = useState<string[]>(
    editingTemplate?.accessRoles ?? ["Admin", "Branch Manager"]
  );
  const [status, setStatus] = useState<"Active" | "Draft" | "Archived">(
    editingTemplate?.templateStatus ?? "Active"
  );
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!templateName.trim()) {
      setError("Template Name is required.");
      return;
    }
    if (!description.trim()) {
      setError("Template Description is required.");
      return;
    }
    if (accessRoles.length === 0) {
      setError("Select at least one access permission.");
      return;
    }

    const fileName = selectedFile
      ? selectedFile.name
      : editingTemplate?.fileName ?? `${templateName.trim()}.pdf`;
    const fileSize = selectedFile
      ? formatBytes(selectedFile.size)
      : editingTemplate?.fileSize ?? "520 KB";

    onSave(
      {
        templateName: templateName.trim(),
        templateCategory,
        description: description.trim(),
        fileName,
        fileSize,
        branch,
        accessRoles,
        status,
      },
      editingTemplate?.id
    );
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editingTemplate ? "Edit Master Template" : "Add Template"}
          </DialogTitle>
          <DialogDescription>
            {editingTemplate
              ? "Update template metadata, branch scope, or access permissions."
              : "Add a reusable master contract, notice, or inspection template."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="tpl-name">Template Name *</Label>
            <Input
              id="tpl-name"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="e.g. AST Tenancy Agreement (Template)"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="tpl-cat">Template Category *</Label>
              <select
                id="tpl-cat"
                value={templateCategory}
                onChange={(e) =>
                  setTemplateCategory(e.target.value as TemplateCategory)
                }
                className={selectClass}
              >
                {TEMPLATE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="tpl-status">Status *</Label>
              <select
                id="tpl-status"
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as "Active" | "Draft" | "Archived")
                }
                className={selectClass}
              >
                <option value="Active">Active</option>
                <option value="Draft">Draft</option>
                <option value="Archived">Archived</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="tpl-desc">Description *</Label>
            <textarea
              id="tpl-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe when staff should use this master template..."
              className="w-full rounded-lg border border-[#DCD6CC] bg-white px-3 py-2 text-sm text-[#252B35] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="tpl-branch">Applicable Branch *</Label>
            <select
              id="tpl-branch"
              value={branch}
              onChange={(e) => setBranch(e.target.value as FilesBranch)}
              className={selectClass}
            >
              {FILES_BRANCHES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label>Upload Template (PDF / DOCX)</Label>
            <label
              htmlFor="tpl-file-input"
              className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#C9C1B4] bg-[#FAF8F4] px-4 py-4 text-xs text-[#252B35] hover:bg-[#F5F1E9] cursor-pointer"
            >
              <input
                id="tpl-file-input"
                type="file"
                accept=".pdf,.docx"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  const err = validatePickedFile(file);
                  if (err) {
                    setError(err);
                    return;
                  }
                  setError(null);
                  setSelectedFile(file);
                }}
                className="sr-only"
              />
              <CloudUpload className="h-5 w-5 text-[#102541]" aria-hidden="true" />
              <span>
                {selectedFile
                  ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                  : editingTemplate
                    ? `Current: ${editingTemplate.fileName} (click to replace)`
                    : "Choose PDF or DOCX template file"}
              </span>
            </label>
          </div>

          <div className="space-y-1.5">
            <Label>Access Permissions *</Label>
            <div className="flex flex-wrap gap-2">
              {ACCESS_PERMISSION_OPTIONS.map((role) => {
                const active = accessRoles.includes(role);
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() =>
                      setAccessRoles((prev) =>
                        prev.includes(role)
                          ? prev.filter((r) => r !== role)
                          : [...prev, role]
                      )
                    }
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                      active
                        ? "border-[#102541] bg-[#102541] text-white"
                        : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                    )}
                  >
                    {role}
                  </button>
                );
              })}
            </div>
          </div>

          {error && <p className="text-xs font-medium text-[#DC2626]">{error}</p>}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-[#102541] text-white hover:bg-[#19355B]"
            >
              Save Template
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. File Preview Dialog                                                      */
/* -------------------------------------------------------------------------- */
export function FilePreviewDialog({
  file,
  onOpenChange,
}: {
  file: FileRepositoryRecord | null;
  onOpenChange: (open: boolean) => void;
}) {
  const handleDownload = () => {
    if (!file) return;
    if (file.previewUrl) {
      void triggerUrlFileDownload(file.previewUrl, file.fileName)
        .then(() => toast.success(`Downloaded ${file.fileName}`))
        .catch(() => toast.error(`Unable to download ${file.fileName}`));
      return;
    }
    if (IS_MOCK_MODE) {
      triggerMockPdfDownload(file.fileName, file.fileName, [
        `Document Ref: ${file.documentRef}`,
        `Type: ${file.fileType}`,
        `Linked To: ${file.linkedLabel}`,
        `Branch: ${file.branch}`,
        `Uploaded On: ${file.uploadedOn} by ${file.uploadedBy}`,
        `Access: ${file.accessRoles.join(", ")}`,
      ]);
      toast.success(`Downloaded ${file.fileName} (Mock preview)`);
      return;
    }
    toast.error(`Unable to download ${file.fileName}`);
  };

  return (
    <Dialog open={file !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        {file && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {file.extension === "JPG" || file.extension === "PNG" ? (
                  <FileImage
                    className="h-5 w-5 shrink-0 text-[#2563EB]"
                    aria-hidden="true"
                  />
                ) : (
                  <FileText
                    className="h-5 w-5 shrink-0 text-[#DC2626]"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">{file.fileName}</span>
              </DialogTitle>
              <DialogDescription>
                {file.documentRef} · {file.extension} · {file.fileSize} · Uploaded{" "}
                {file.uploadedOn}
              </DialogDescription>
            </DialogHeader>

            <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#FAF8F4] p-4">
              {file.previewUrl &&
              (file.extension === "JPG" || file.extension === "PNG") ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={file.previewUrl}
                  alt={file.fileName}
                  className="mx-auto max-h-56 rounded-lg object-contain"
                />
              ) : file.previewUrl && file.extension === "PDF" ? (
                <iframe
                  src={file.previewUrl}
                  title={file.fileName}
                  className="h-56 w-full rounded-lg bg-white"
                />
              ) : (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#DCD6CC] bg-white py-8 text-center">
                  <FileText
                    className="h-10 w-10 text-[#102541]/70"
                    aria-hidden="true"
                  />
                  <p className="mt-2.5 text-sm font-semibold text-[#252B35]">
                    {file.fileName}
                  </p>
                  <p className="mt-1 max-w-xs text-xs text-[#667085]">
                    Open or download this {file.extension} file to view the stored document.
                  </p>
                </div>
              )}
            </div>

            <dl className="divide-y divide-[#EEF0F4] text-sm">
              <MetaRow label="File Type" value={file.fileType} />
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-[#667085]">Linked To</dt>
                <dd className="text-right font-medium text-[#252B35]">
                  {file.linkedHref?.startsWith("/properties/") ? (
                    <SafePropertyLink
                      reference={{ propertyName: file.propertyName }}
                      showUnlinkedBadge
                      className="inline-flex items-center gap-1 text-[#102541] underline underline-offset-2"
                      unresolvedClassName="justify-end font-medium text-[#252B35]"
                    >
                      {file.linkedLabel}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </SafePropertyLink>
                  ) : file.linkedHref ? (
                    <Link
                      href={file.linkedHref}
                      className="inline-flex items-center gap-1 text-[#102541] underline underline-offset-2"
                    >
                      {file.linkedLabel}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  ) : (
                    file.linkedLabel
                  )}
                </dd>
              </div>
              <MetaRow label="Branch" value={file.branch} />
              <MetaRow label="Uploaded By" value={file.uploadedBy} />
              <MetaRow label="Access" value={file.accessRoles.join(", ")} />
              {file.notes && <MetaRow label="Notes" value={file.notes} />}
            </dl>

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button
                type="button"
                onClick={handleDownload}
                className="bg-[#B8955C] text-white hover:bg-[#A6834B]"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Edit Metadata Dialog                                                     */
/* -------------------------------------------------------------------------- */
export function FileEditMetadataDialog({
  file,
  onOpenChange,
  onSave,
}: {
  file: FileRepositoryRecord | null;
  onOpenChange: (open: boolean) => void;
  onSave: (
    fileId: string,
    patch: {
      fileName: string;
      fileType: ManagedFileType;
      branch: FilesBranch;
      notes: string;
    }
  ) => void;
}) {
  const [fileName, setFileName] = useState(file?.fileName ?? "");
  const [fileType, setFileType] = useState<ManagedFileType>(
    file?.fileType ?? "Contract"
  );
  const [branch, setBranch] = useState<FilesBranch>(
    file?.branch ?? "Premier Properties Stratford"
  );
  const [notes, setNotes] = useState(file?.notes ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !fileName.trim()) return;
    onSave(file.id, { fileName: fileName.trim(), fileType, branch, notes });
    onOpenChange(false);
  };

  return (
    <Dialog open={file !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        {file && (
          <>
            <DialogHeader>
              <DialogTitle>Edit File Metadata</DialogTitle>
              <DialogDescription>{file.documentRef}</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1">
                <Label htmlFor="em-name">Document Name *</Label>
                <Input
                  id="em-name"
                  required
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="em-type">File Type</Label>
                <select
                  id="em-type"
                  value={fileType}
                  onChange={(e) => setFileType(e.target.value as ManagedFileType)}
                  className={selectClass}
                >
                  {MANAGED_FILE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="em-branch">Branch</Label>
                <select
                  id="em-branch"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value as FilesBranch)}
                  className={selectClass}
                >
                  {FILES_BRANCHES.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="em-notes">Notes</Label>
                <textarea
                  id="em-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-[#DCD6CC] bg-white px-3 py-2 text-sm text-[#252B35]"
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => onOpenChange(false)}>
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
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. Replace File Dialog                                                      */
/* -------------------------------------------------------------------------- */
export function FileReplaceDialog({
  file,
  onOpenChange,
  onReplace,
}: {
  file: FileRepositoryRecord | null;
  onOpenChange: (open: boolean) => void;
  onReplace: (
    fileId: string,
    replacement: {
      fileName: string;
      extension: FileRepositoryRecord["extension"];
      fileSize: string;
      previewUrl?: string;
    }
  ) => void;
}) {
  const [newFile, setNewFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    const err = validatePickedFile(newFile);
    if (err || !newFile) {
      setError(err ?? "Select a replacement file.");
      return;
    }
    const ext = detectExt(newFile.name);
    onReplace(file.id, {
      fileName: newFile.name,
      extension: ext,
      fileSize: formatBytes(newFile.size),
      previewUrl:
        ext === "JPG" || ext === "PNG" ? URL.createObjectURL(newFile) : undefined,
    });
    setNewFile(null);
    onOpenChange(false);
  };

  return (
    <Dialog open={file !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        {file && (
          <>
            <DialogHeader>
              <DialogTitle>Replace File</DialogTitle>
              <DialogDescription>
                Replace <strong>{file.fileName}</strong> while keeping linked record and
                permissions intact.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <label
                htmlFor="replace-file-input"
                className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#C9C1B4] bg-[#FAF8F4] px-4 py-6 text-center cursor-pointer hover:bg-[#F5F1E9]"
              >
                <input
                  id="replace-file-input"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] ?? null;
                    setError(validatePickedFile(picked));
                    setNewFile(picked);
                  }}
                  className="sr-only"
                />
                {newFile ? (
                  <CheckCircle2
                    className="h-7 w-7 text-[#16A34A]"
                    aria-hidden="true"
                  />
                ) : (
                  <CloudUpload
                    className="h-7 w-7 text-[#102541]"
                    aria-hidden="true"
                  />
                )}
                <p className="mt-2 text-sm font-semibold text-[#252B35]">
                  {newFile
                    ? `${newFile.name} (${formatBytes(newFile.size)})`
                    : "Click to select replacement file"}
                </p>
                <p className="mt-0.5 text-xs text-[#667085]">
                  PDF, JPG, PNG, DOCX, XLSX (Max 20 MB)
                </p>
              </label>

              {error && <p className="text-xs font-medium text-[#DC2626]">{error}</p>}

              <DialogFooter>
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="bg-[#102541] text-white hover:bg-[#19355B]"
                >
                  Replace File
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. Change Access Permissions Dialog                                         */
/* -------------------------------------------------------------------------- */
export function FilePermissionsDialog({
  file,
  onOpenChange,
  onSave,
}: {
  file: FileRepositoryRecord | null;
  onOpenChange: (open: boolean) => void;
  onSave: (fileId: string, accessRoles: string[]) => void;
}) {
  const [roles, setRoles] = useState<string[]>(file?.accessRoles ?? []);

  const toggle = (role: string) => {
    setRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const handleSave = () => {
    if (!file || roles.length === 0) {
      toast.error("Select at least one authorised role.");
      return;
    }
    onSave(file.id, roles);
    onOpenChange(false);
  };

  return (
    <Dialog open={file !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        {file && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#B8955C]" aria-hidden="true" />
                Change Access Permissions
              </DialogTitle>
              <DialogDescription>
                Choose which departments or roles can view{" "}
                <strong>{file.fileName}</strong>.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-wrap gap-2 py-2">
              {ACCESS_PERMISSION_OPTIONS.map((role) => {
                const active = roles.includes(role);
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => toggle(role)}
                    className={cn(
                      "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                      active
                        ? "border-[#102541] bg-[#102541] text-white"
                        : "border-[#DCD6CC] bg-white text-[#252B35] hover:bg-[#FAF8F4]"
                    )}
                  >
                    {role}
                  </button>
                );
              })}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleSave}
                className="bg-[#102541] text-white hover:bg-[#19355B]"
              >
                Update Permissions
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-[#667085]">{label}</dt>
      <dd className="text-right font-medium text-[#252B35]">{value}</dd>
    </div>
  );
}
