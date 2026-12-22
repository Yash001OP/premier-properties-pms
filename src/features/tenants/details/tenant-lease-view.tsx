"use client";

import React, { useEffect, useState } from "react";
import {
  Calendar,
  Coins,
  Download,
  Eye,
  FileText,
  Home,
  RefreshCw,
  Send,
} from "lucide-react";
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
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import {
  DocumentPreviewDialog,
  type PreviewDocumentData,
} from "@/features/properties/shared/document-preview-dialog";
import { triggerMockPdfDownload } from "@/features/properties/shared/download-helper";
import { useTenantsStore } from "@/features/tenants/context/tenants-store-context";
import { formatGbpAmount } from "@/features/tenants/data/tenants-module-data";

export function TenantLeaseView({ tenantId }: { tenantId: string }) {
  const { getTenantById, tenantsReady, sendForESignature, refreshESignatureStatus, renewLease, recordNotice } =
    useTenantsStore();
  const tenant = getTenantById(tenantId);

  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentData | null>(null);
  const [eSigConfirmOpen, setESigConfirmOpen] = useState(false);
  const [renewOpen, setRenewOpen] = useState(false);
  const [noticeConfirmOpen, setNoticeConfirmOpen] = useState(false);

  const [renewForm, setRenewForm] = useState({
    newMoveInDate: "2027-04-01",
    newLeaseEndDate: "2028-03-31",
    newMonthlyRent: String(tenant?.placement.monthlyRent ?? 1150),
  });
  const [renewError, setRenewError] = useState<string | null>(null);

  const [noticeDate, setNoticeDate] = useState("");
  const [moveOutDate, setMoveOutDate] = useState("");
  const [noticeReason, setNoticeReason] = useState("");
  const [noticeError, setNoticeError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenant?.id) return;
    void refreshESignatureStatus(tenant.id);
  }, [refreshESignatureStatus, tenant?.id]);

  if (!tenantsReady) {
    return <p className="text-sm text-[#6B7280]">Loading tenant...</p>;
  }
  if (!tenant) {
    return <p className="text-sm text-[#6B7280]">Tenant not found.</p>;
  }

  const openAgreementPreview = () => {
    if (!tenant.placement.agreementDocument) {
      toast.info("No Tenancy Agreement uploaded yet.");
      return;
    }
    if (tenant.placement.agreementDocumentUrl) {
      window.open(tenant.placement.agreementDocumentUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setPreviewDoc({
      name: tenant.placement.agreementDocument,
      category: "Tenancy Agreement",
      fileSize: "1.8 MB",
      subtitle: `Lease ${tenant.placement.leaseId}`,
      metadata: [
        { label: "Tenant", value: `${tenant.profile.fullName} (${tenant.tenantCode})` },
        {
          label: "Property / Unit",
          value: `${tenant.placement.propertyName} / ${tenant.placement.unitName}`,
        },
        { label: "Lease ID", value: tenant.placement.leaseId },
        {
          label: "Term",
          value: `${tenant.placement.moveInDate} – ${tenant.placement.leaseEndDate}`,
        },
        { label: "Monthly Rent", value: formatGbpAmount(tenant.placement.monthlyRent) },
        { label: "E-Signature Status", value: tenant.placement.eSignatureStatus },
      ],
    });
  };

  const handleDownloadLease = () => {
    if (!tenant.placement.agreementDocument) {
      toast.info("No Tenancy Agreement uploaded yet.");
      return;
    }
    if (tenant.placement.agreementDocumentUrl) {
      const link = document.createElement("a");
      link.href = tenant.placement.agreementDocumentUrl;
      link.download = tenant.placement.agreementDocument;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Downloaded ${tenant.placement.agreementDocument}`);
      return;
    }
    triggerMockPdfDownload(
      tenant.placement.agreementDocument,
      `Lease Agreement — ${tenant.profile.fullName}`,
      [
        `Tenant ID: ${tenant.tenantCode}`,
        `Lease ID: ${tenant.placement.leaseId}`,
        `Property: ${tenant.placement.propertyName} / ${tenant.placement.unitName}`,
        `Tenancy Type: ${tenant.placement.tenantType}`,
        `Term: ${tenant.placement.moveInDate} to ${tenant.placement.leaseEndDate}`,
        `Monthly Rent: ${formatGbpAmount(tenant.placement.monthlyRent)} (${tenant.placement.rentFrequency})`,
        `Deposit: ${formatGbpAmount(tenant.placement.depositAmount)} (${tenant.placement.depositSchemeRef})`,
        `E-Signature Status: ${tenant.placement.eSignatureStatus}`,
      ]
    );
    toast.success(`Generated ${tenant.placement.agreementDocument} (Mock preview)`);
  };

  const handleConfirmESignature = async () => {
    try {
      const result = await sendForESignature(tenant.id);
      setESigConfirmOpen(false);
      if (result.signingUrl) {
        window.open(result.signingUrl, "_blank", "noopener,noreferrer");
        toast.success(
          `Adobe Sign agreement sent to ${tenant.profile.email}. The signing page is open.`
        );
        return;
      }
      toast.success(
        `Lease agreement sent to ${tenant.profile.email} for e-signature`
      );
    } catch (error) {
      setESigConfirmOpen(false);
      toast.error(
        error instanceof Error ? error.message : "Failed to send for e-signature"
      );
    }
  };

  const handleOpenRenewModal = () => {
    setRenewForm({
      newMoveInDate: "2027-04-01",
      newLeaseEndDate: "2028-03-31",
      newMonthlyRent: String(tenant.placement.monthlyRent),
    });
    setRenewError(null);
    setRenewOpen(true);
  };

  const handleSubmitRenewal = (e: React.FormEvent) => {
    e.preventDefault();
    const rent = Number(renewForm.newMonthlyRent);
    if (!renewForm.newMoveInDate || !renewForm.newLeaseEndDate) {
      setRenewError("Start date and end date are required.");
      return;
    }
    if (renewForm.newLeaseEndDate <= renewForm.newMoveInDate) {
      setRenewError("New lease end date must be after start date.");
      return;
    }
    if (Number.isNaN(rent) || rent <= 0) {
      setRenewError("Enter a valid monthly rent amount.");
      return;
    }
    void renewLease(tenant.id, {
      newMoveInDate: renewForm.newMoveInDate,
      newLeaseEndDate: renewForm.newLeaseEndDate,
      newMonthlyRent: rent,
    }).then(() => {
      setRenewOpen(false);
      toast.success(`Lease renewed for ${tenant.profile.fullName}`);
    }).catch((error) => {
      toast.error(error instanceof Error ? error.message : "Could not renew lease");
    });
  };

  const handleRequestNoticeConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setNoticeError(null);
    if (!noticeDate || !moveOutDate) {
      setNoticeError("Please select both a Notice Date and a Move-Out Date.");
      return;
    }
    if (moveOutDate < noticeDate) {
      setNoticeError("Move-Out Date cannot be earlier than Notice Date.");
      return;
    }
    if (!noticeReason.trim()) {
      setNoticeError("Please enter a reason for notice / move-out.");
      return;
    }
    setNoticeConfirmOpen(true);
  };

  const handleConfirmNotice = () => {
    void recordNotice(tenant.id, {
      noticeDate,
      moveOutDate,
      reason: noticeReason,
    }).then(() => {
      setNoticeConfirmOpen(false);
      setNoticeDate("");
      setMoveOutDate("");
      setNoticeReason("");
      toast.success(`Notice recorded for ${tenant.profile.fullName}`);
    }).catch((error) => {
      toast.error(error instanceof Error ? error.message : "Could not record notice");
    });
  };

  return (
    <div className="space-y-5">
      {/* Top 2x2 Cards Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Tenancy Information */}
        <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2.5 text-[#111827]">
            <Home className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
            <h2 className="text-sm font-bold">Tenancy Information</h2>
          </div>
          <dl className="divide-y divide-[#EEF0F4] text-sm">
            <DetailRow label="Tenant Type" value={tenant.placement.tenantType} />
            <DetailRow label="Property" value={tenant.placement.propertyName} />
            <DetailRow label="Unit" value={tenant.placement.unitName} />
            <DetailRow label="Move-in Date" value={tenant.placement.moveInDate} />
            <DetailRow label="Lease End Date" value={tenant.placement.leaseEndDate} />
            <DetailRow label="Status" value={tenant.status} />
          </dl>
        </section>

        {/* Rent & Deposit */}
        <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2.5 text-[#111827]">
            <Coins className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
            <h2 className="text-sm font-bold">Rent &amp; Deposit</h2>
          </div>
          <dl className="divide-y divide-[#EEF0F4] text-sm">
            <DetailRow
              label="Monthly Rent"
              value={formatGbpAmount(tenant.placement.monthlyRent)}
            />
            <DetailRow label="Rent Frequency" value={tenant.placement.rentFrequency} />
            <DetailRow
              label="Deposit Amount"
              value={formatGbpAmount(tenant.placement.depositAmount)}
            />
            <DetailRow
              label="Deposit Scheme Reference"
              value={tenant.placement.depositSchemeRef}
            />
            <DetailRow
              label="Current Balance / Arrears"
              value={formatGbpAmount(tenant.placement.currentBalance)}
            />
          </dl>
        </section>

        {/* Lease Agreement */}
        <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2.5 text-[#111827]">
            <FileText className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
            <h2 className="text-sm font-bold">Lease Agreement</h2>
          </div>
          <dl className="divide-y divide-[#EEF0F4] text-sm">
            <DetailRow label="Lease ID" value={tenant.placement.leaseId} />

            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <dt className="font-medium text-[#1E242E]">Agreement Document</dt>
              <dd>
                <div className="inline-flex items-center gap-2 rounded-md border border-[#E5E7EB] bg-[#F3F4F6] px-2.5 py-1.5 text-xs text-[#252B35]">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-red-600/10 text-red-600">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="max-w-[200px] truncate font-medium">
                    {tenant.placement.agreementDocument}
                  </span>
                  <button
                    type="button"
                    onClick={openAgreementPreview}
                    aria-label="Preview agreement PDF"
                    className="rounded p-1 text-[#4B5563] transition-colors hover:bg-white hover:text-[#102541] cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadLease}
                    aria-label="Download agreement PDF"
                    className="rounded p-1 text-[#4B5563] transition-colors hover:bg-white hover:text-[#102541] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </dd>
            </div>

            <DetailRow
              label="E-Signature Status"
              value={tenant.placement.eSignatureStatus}
            />
            <DetailRow label="Signed On" value={tenant.placement.signedOn} />
          </dl>
        </section>

        {/* Lease Actions */}
        <section className="flex flex-col rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
          <h2 className="text-sm font-bold text-[#111827]">Lease Actions</h2>

          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={handleDownloadLease}
              className="h-11 w-full max-w-[260px] justify-center gap-2.5 rounded-lg border-[#D1D5DB] bg-white text-sm font-semibold text-[#111827] hover:bg-[#FAF8F4]"
            >
              <FileText className="h-4 w-4 text-[#252B35]" aria-hidden="true" />
              Generate Lease PDF
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => setESigConfirmOpen(true)}
              className="h-11 w-full max-w-[260px] justify-center gap-2.5 rounded-lg border-[#D1D5DB] bg-white text-sm font-semibold text-[#111827] hover:bg-[#FAF8F4]"
            >
              <Send className="h-4 w-4 text-[#252B35]" aria-hidden="true" />
              Send for E-Signature
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={handleOpenRenewModal}
              className="h-11 w-full max-w-[260px] justify-center gap-2.5 rounded-lg border-[#D1D5DB] bg-white text-sm font-semibold text-[#111827] hover:bg-[#FAF8F4]"
            >
              <RefreshCw className="h-4 w-4 text-[#252B35]" aria-hidden="true" />
              Renew Lease
            </Button>
          </div>
        </section>
      </div>

      {/* Bottom Full-Width Card: Notice / Move-Out */}
      <section className="rounded-xl border border-[#E5E0D8] bg-white px-6 py-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-[#111827]">
            <Calendar className="h-5 w-5 text-[#1E242E]" aria-hidden="true" />
            <h2 className="text-sm font-bold">Notice / Move-Out</h2>
          </div>

          {tenant.placement.noticeDate && (
            <span className="rounded-md bg-[#FEF3C7] px-2.5 py-1 text-xs font-medium text-[#B45309]">
              Notice recorded: {tenant.placement.noticeDate} · Move-Out:{" "}
              {tenant.placement.moveOutDate}
            </span>
          )}
        </div>

        <form onSubmit={handleRequestNoticeConfirm} className="space-y-3">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
            <div className="space-y-1.5 md:col-span-3">
              <label
                htmlFor="notice-date"
                className="block text-xs font-medium text-[#252B35]"
              >
                Notice Date
              </label>
              <input
                id="notice-date"
                type="date"
                value={noticeDate}
                onChange={(e) => setNoticeDate(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
              />
            </div>

            <div className="space-y-1.5 md:col-span-3">
              <label
                htmlFor="move-out-date"
                className="block text-xs font-medium text-[#252B35]"
              >
                Move-Out Date
              </label>
              <input
                id="move-out-date"
                type="date"
                value={moveOutDate}
                onChange={(e) => setMoveOutDate(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
              />
            </div>

            <div className="space-y-1.5 md:col-span-4">
              <label
                htmlFor="notice-reason"
                className="block text-xs font-medium text-[#252B35]"
              >
                Reason
              </label>
              <input
                id="notice-reason"
                type="text"
                placeholder="Enter Reason"
                value={noticeReason}
                onChange={(e) => setNoticeReason(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm text-[#252B35] placeholder:text-[#9CA3AF] focus:border-[#102541] focus:outline-none focus:ring-2 focus:ring-[#102541]/15"
              />
            </div>

            <div className="md:col-span-2 md:flex md:justify-end">
              <Button
                type="submit"
                className="h-10 w-full rounded-lg bg-[#102541] px-4 text-sm font-medium text-white hover:bg-[#19355B] md:w-auto"
              >
                Record Notice
              </Button>
            </div>
          </div>

          {noticeError && (
            <p className="text-xs font-medium text-red-600">{noticeError}</p>
          )}
        </form>
      </section>

      {/* Reusable Document Preview Modal */}
      <DocumentPreviewDialog
        document={previewDoc}
        onOpenChange={(open) => !open && setPreviewDoc(null)}
      />

      {/* E-Signature Confirmation Dialog */}
      <ConfirmDialog
        open={eSigConfirmOpen}
        onOpenChange={setESigConfirmOpen}
        title="Send Lease for E-Signature"
        description={`Send the lease for ${tenant.profile.fullName} (${tenant.profile.email}) to Adobe Acrobat Sign? Status updates only after Adobe accepts the agreement.`}
        confirmLabel="Send Agreement"
        onConfirm={handleConfirmESignature}
      />

      {/* Notice Confirmation Dialog */}
      <ConfirmDialog
        open={noticeConfirmOpen}
        onOpenChange={setNoticeConfirmOpen}
        title="Confirm Notice / Move-Out"
        description={`Record move-out notice for ${tenant.profile.fullName} with move-out date ${moveOutDate}? This will update the tenant status to Notice and log an entry in Record History.`}
        confirmLabel="Record Notice"
        onConfirm={handleConfirmNotice}
      />

      {/* Renew Lease Dialog */}
      <Dialog open={renewOpen} onOpenChange={setRenewOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Renew Lease Agreement</DialogTitle>
            <DialogDescription>
              Create a renewed fixed term for {tenant.profile.fullName} at{" "}
              {tenant.placement.propertyName} / {tenant.placement.unitName}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitRenewal} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="renew-start">New Start Date</Label>
                <Input
                  id="renew-start"
                  type="date"
                  value={renewForm.newMoveInDate}
                  onChange={(e) =>
                    setRenewForm((f) => ({ ...f, newMoveInDate: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="renew-end">New End Date</Label>
                <Input
                  id="renew-end"
                  type="date"
                  value={renewForm.newLeaseEndDate}
                  onChange={(e) =>
                    setRenewForm((f) => ({ ...f, newLeaseEndDate: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="renew-rent">Monthly Rent (£)</Label>
                <Input
                  id="renew-rent"
                  type="number"
                  min="1"
                  value={renewForm.newMonthlyRent}
                  onChange={(e) =>
                    setRenewForm((f) => ({ ...f, newMonthlyRent: e.target.value }))
                  }
                />
              </div>
            </div>
            {renewError && <p className="text-xs font-medium text-red-600">{renewError}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setRenewOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-[#102541] text-white hover:bg-[#19355B]"
              >
                Confirm Renewal
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt className="font-medium text-[#1E242E]">{label}</dt>
      <dd className="text-right text-[#4B5563]">{value}</dd>
    </div>
  );
}
