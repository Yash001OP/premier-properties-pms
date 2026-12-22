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
import {
  TenancyAgreementUpload,
  type StagedTenancyAgreementFile,
} from "@/features/tenants/components/tenancy-agreement-upload";
import { useTenantsStore } from "@/features/tenants/context/tenants-store-context";
import {
  TENANT_RELATIONSHIPS,
  findTenancyAgreementDocument,
  type TenantDocumentRecord,
  type TenantRecordStatus,
} from "@/features/tenants/data/tenants-module-data";
import { cn } from "@/lib/utils";

export function TenantDetailsShell({ tenantId }: { tenantId: string }) {
  const pathname = usePathname();
  const { can } = usePermissions();
  const canManageAgreement = can("files:write");
  const {
    getTenantById,
    tenantsReady,
    updateTenantProfile,
    upsertTenancyAgreement,
    removeTenancyAgreement,
  } = useTenantsStore();
  const tenant = getTenantById(tenantId);

  const [editOpen, setEditOpen] = useState(false);
  const [editAgreementDraft, setEditAgreementDraft] =
    useState<StagedTenancyAgreementFile | null>(null);
  const [removeAgreementFlag, setRemoveAgreementFlag] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentData | null>(null);
  const [formState, setFormState] = useState({
    title: tenant?.profile.title ?? "Mr",
    firstName: tenant?.profile.firstName ?? "",
    lastName: tenant?.profile.lastName ?? "",
    dateOfBirth: tenant?.profile.dateOfBirth ?? "",
    phone: tenant?.profile.phone ?? "",
    email: tenant?.profile.email ?? "",
    emergencyName: tenant?.profile.emergencyContact.name ?? "",
    emergencyRelationship: tenant?.profile.emergencyContact.relationship ?? "Spouse",
    emergencyPhone: tenant?.profile.emergencyContact.phone ?? "",
    status: (tenant?.status ?? "Active") as TenantRecordStatus,
  });

  if (!tenantsReady) {
    return <p className="text-sm text-[#6B7280]">Loading tenant...</p>;
  }
  if (!tenant) {
    return <p className="text-sm text-[#6B7280]">Tenant not found.</p>;
  }

  const baseHref = `/tenants/${tenant.id}`;
  const tabs = [
    { label: "Overview", href: baseHref, exact: true },
    { label: "Tenancy & Lease", href: `${baseHref}/lease`, exact: false },
    { label: "Documents", href: `${baseHref}/documents`, exact: false },
    { label: "History", href: `${baseHref}/history`, exact: false },
  ];

  const existingAgreementDoc = findTenancyAgreementDocument(tenant) ?? null;

  const openEditModal = () => {
    setFormState({
      title: tenant.profile.title,
      firstName: tenant.profile.firstName,
      lastName: tenant.profile.lastName,
      dateOfBirth: tenant.profile.dateOfBirth,
      phone: tenant.profile.phone,
      email: tenant.profile.email,
      emergencyName: tenant.profile.emergencyContact.name,
      emergencyRelationship: tenant.profile.emergencyContact.relationship,
      emergencyPhone: tenant.profile.emergencyContact.phone,
      status: tenant.status,
    });
    setEditAgreementDraft(null);
    setRemoveAgreementFlag(false);
    setEditOpen(true);
  };

  const handlePreviewAgreement = (doc: TenantDocumentRecord) => {
    const directUrl = doc.previewUrl ?? tenant.placement.agreementDocumentUrl;
    if (directUrl) {
      window.open(directUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPreviewDoc({
      name: doc.name,
      category: "Tenancy Agreement",
      fileSize: doc.fileSize,
      subtitle: `${tenant.profile.fullName} (${tenant.tenantCode})`,
      metadata: [
        { label: "Document Name", value: doc.name },
        { label: "Category", value: "Tenancy Agreement" },
        { label: "Uploaded Date", value: doc.uploadedDate },
        { label: "Uploaded By", value: doc.uploadedBy },
      ],
    });
  };

  const handleDownloadAgreement = (doc: TenantDocumentRecord) => {
    const directUrl = doc.previewUrl ?? tenant.placement.agreementDocumentUrl;
    if (directUrl) {
      const link = document.createElement("a");
      link.href = directUrl;
      link.download = doc.name;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Downloaded ${doc.name}`);
      return;
    }
    triggerMockPdfDownload(doc.name, `Tenancy Agreement — ${tenant.profile.fullName}`, [
      `Tenant: ${tenant.profile.fullName} (${tenant.tenantCode})`,
      `Category: Tenancy Agreement`,
      `Uploaded Date: ${doc.uploadedDate}`,
    ]);
    toast.success(`Downloaded ${doc.name} (Mock preview)`);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.firstName.trim() || !formState.lastName.trim()) {
      toast.error("First name and last name are required");
      return;
    }
    await updateTenantProfile(tenant.id, formState);

    if (canManageAgreement) {
      if (editAgreementDraft) {
        upsertTenancyAgreement(tenant.id, {
          name: editAgreementDraft.file.name,
          fileSize: editAgreementDraft.fileSize,
          previewUrl: editAgreementDraft.previewUrl,
          file: editAgreementDraft.file,
        });
      } else if (removeAgreementFlag && existingAgreementDoc) {
        removeTenancyAgreement(tenant.id);
      }
    }

    setEditAgreementDraft(null);
    setRemoveAgreementFlag(false);
    setEditOpen(false);
    toast.success("Tenant record updated");
  };

  const statusBadgeClass =
    tenant.status === "Active"
      ? "bg-[#DCFCE7] text-[#15803D]"
      : tenant.status === "Notice"
        ? "bg-[#FEF3C7] text-[#B45309]"
        : "bg-[#E5E7EB] text-[#4B5563]";

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
        <Link
          href="/tenants"
          className="inline-flex items-center gap-1 text-[#6B7280] transition-colors hover:text-[#102541]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Tenants &amp; Councils
        </Link>
        <span className="text-[#9CA3AF]">/</span>
        <span className="font-semibold text-[#1E242E]">Tenant Details</span>
      </nav>

      {/* Tenant Identity Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight text-[#111827]">
            {tenant.profile.fullName}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded border border-[#DCD6CC] bg-white px-2.5 py-1 font-medium text-[#252B35]">
              Tenant ID: {tenant.tenantCode}
            </span>
            <span className="rounded border border-[#DCD6CC] bg-white px-2.5 py-1 font-medium text-[#252B35]">
              {tenant.placement.tenantType}
            </span>
            <span
              className={cn(
                "rounded px-2.5 py-1 font-semibold",
                statusBadgeClass
              )}
            >
              {tenant.status}
            </span>
            <span className="hidden h-4 w-px bg-[#C9C1B4] sm:inline-block" aria-hidden="true" />
            <span className="font-medium text-[#252B35]">
              {tenant.placement.propertyName} / {tenant.placement.unitName}
            </span>
            <span className="hidden h-4 w-px bg-[#C9C1B4] sm:inline-block" aria-hidden="true" />
            <span className="font-medium text-[#252B35]">
              Branch: {tenant.placement.branch}
            </span>
          </div>
        </div>

        <PermissionGate permission="tenants:write">
          <Button
            type="button"
            onClick={openEditModal}
            className="h-10 rounded-lg bg-[#B8955C] px-4 text-sm font-medium text-white shadow-xs hover:bg-[#A6834B]"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            Edit Tenant
          </Button>
        </PermissionGate>
      </div>

      {/* Section Navigation Tabs */}
      <nav
        aria-label="Tenant detail sections"
        className="flex flex-wrap items-center gap-2.5 pt-1"
      >
        {tabs.map((tab) => {
          const isActive = tab.exact
            ? pathname === tab.href || pathname === `/tenants/${tenantId}`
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

      {/* Edit Tenant Dialog */}
      <Dialog
        open={editOpen}
        onOpenChange={(nextOpen) => {
          setEditOpen(nextOpen);
          if (!nextOpen) {
            setEditAgreementDraft(null);
            setRemoveAgreementFlag(false);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Tenant Profile</DialogTitle>
            <DialogDescription>
              Update contact details, emergency contact, or account status for {tenant.tenantCode}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-first-name">First Name</Label>
                <Input
                  id="edit-first-name"
                  required
                  value={formState.firstName}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, firstName: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-last-name">Last Name</Label>
                <Input
                  id="edit-last-name"
                  required
                  value={formState.lastName}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, lastName: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-phone">Phone</Label>
                <Input
                  id="edit-phone"
                  required
                  value={formState.phone}
                  onChange={(e) => setFormState((s) => ({ ...s, phone: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-email">Email</Label>
                <Input
                  id="edit-email"
                  type="email"
                  required
                  value={formState.email}
                  onChange={(e) => setFormState((s) => ({ ...s, email: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-dob">Date of Birth</Label>
                <Input
                  id="edit-dob"
                  value={formState.dateOfBirth}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, dateOfBirth: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-status">Status</Label>
                <select
                  id="edit-status"
                  value={formState.status}
                  onChange={(e) =>
                    setFormState((s) => ({
                      ...s,
                      status: e.target.value as TenantRecordStatus,
                    }))
                  }
                  className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                >
                  <option value="Active">Active</option>
                  <option value="Notice">Notice</option>
                  <option value="Archived">Archived</option>
                </select>
              </div>
            </div>

            <div className="border-t border-[#EEEAE2] pt-3">
              <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
                Emergency Contact
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="edit-em-name">Contact Name</Label>
                  <Input
                    id="edit-em-name"
                    value={formState.emergencyName}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, emergencyName: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-em-rel">Relationship</Label>
                  <select
                    id="edit-em-rel"
                    value={formState.emergencyRelationship}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        emergencyRelationship: e.target.value,
                      }))
                    }
                    className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                  >
                    {TENANT_RELATIONSHIPS.map((rel) => (
                      <option key={rel} value={rel}>
                        {rel}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-em-phone">Phone</Label>
                  <Input
                    id="edit-em-phone"
                    value={formState.emergencyPhone}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, emergencyPhone: e.target.value }))
                    }
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-[#EEEAE2] pt-3">
              <TenancyAgreementUpload
                mode="edit"
                inputId="edit-tenancy-agreement"
                stagedFile={editAgreementDraft}
                existingDoc={existingAgreementDoc}
                markedForRemoval={removeAgreementFlag}
                canUpload={canManageAgreement}
                canRemove={canManageAgreement}
                onSelectFile={(staged) => {
                  setEditAgreementDraft(staged);
                  setRemoveAgreementFlag(false);
                }}
                onClearStagedFile={() => setEditAgreementDraft(null)}
                onMarkRemoveExisting={() => setRemoveAgreementFlag(true)}
                onUndoRemoveExisting={() => setRemoveAgreementFlag(false)}
                onPreviewExisting={handlePreviewAgreement}
                onDownloadExisting={handleDownloadAgreement}
              />
            </div>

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
