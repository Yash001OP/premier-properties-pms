"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { API_BASE_URL, IS_MOCK_MODE } from "@/lib/api-client";
import { eSignService, leasesService } from "@/services/api";
import {
  INITIAL_TENANTS_DATA,
  PROPERTY_UNIT_CATALOG,
  findTenancyAgreementDocument,
  formatGbpAmount,
  formatUkDateLabel,
  type RightToRentStatus,
  type TenantBookingType,
  type TenantDocumentCategory,
  type TenantDocumentRecord,
  type TenantRecord,
  type TenantRecordStatus,
  type TenantRentFrequency,
} from "@/features/tenants/data/tenants-module-data";

export interface TenancyAgreementUploadInput {
  name: string;
  fileSize: string;
  previewUrl?: string | null;
  file?: File;
}

async function uploadTenancyAgreementToBackend(
  file: File,
  meta: {
    name: string;
    tenantId: string;
    propertyId: string;
    entityReference: string;
  }
): Promise<{ id?: string; webViewUrl?: string | null } | null> {
  if (IS_MOCK_MODE) return null;
  const form = new FormData();
  form.append("file", file);
  form.append("name", meta.name);
  form.append("category", "Lease Agreement");
  form.append("entityType", "Tenant");
  form.append("ownerId", meta.tenantId);
  form.append("propertyId", meta.propertyId);
  form.append("entityReference", meta.entityReference);

  const response = await fetch(`${API_BASE_URL}/files`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  if (!response.ok) return null;
  const json = (await response.json()) as {
    data?: { id?: string; webViewUrl?: string | null };
    id?: string;
    webViewUrl?: string | null;
  };
  return json.data ?? json;
}

async function deleteTenancyAgreementFromBackend(documentId: string): Promise<void> {
  if (IS_MOCK_MODE) return;
  await fetch(`${API_BASE_URL}/files/${encodeURIComponent(documentId)}`, {
    method: "DELETE",
    credentials: "include",
  }).catch(() => {});
}

export interface CreateTenantPayload {
  title: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  dateOfBirth: string;
  emergencyName: string;
  emergencyPhone: string;
  emergencyRelationship: string;
  tenantType: TenantBookingType;
  propertyId: string;
  unitName: string;
  moveInDate: string;
  leaseEndDate: string;
  monthlyRent: number;
  rentFrequency: TenantRentFrequency;
  depositAmount: number;
  depositSchemeRef: string;
  guarantor: "Yes" | "No";
  rightToRent: RightToRentStatus;
  councilAuthority?: string;
  councilCaseRef?: string;
  housingOfficerName?: string;
  housingOfficerPhone?: string;
  linkedLandlordId?: string;
  linkedLandlordName?: string;
  tenancyAgreement?: TenancyAgreementUploadInput;
  uploadedDocuments?: {
    name: string;
    category: TenantDocumentCategory;
    fileSize: string;
  }[];
}

export interface UpdateTenantProfilePayload {
  title: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  phone: string;
  email: string;
  emergencyName: string;
  emergencyRelationship: string;
  emergencyPhone: string;
  status: TenantRecordStatus;
}

export interface RenewLeasePayload {
  newMoveInDate: string;
  newLeaseEndDate: string;
  newMonthlyRent: number;
}

export interface RecordNoticePayload {
  noticeDate: string;
  moveOutDate: string;
  reason: string;
}

export interface UploadTenantDocumentPayload {
  name: string;
  category: TenantDocumentCategory;
  access: "Confidential" | "Internal" | "Shared";
  fileSize?: string;
}

interface TenantsStoreContextValue {
  tenants: TenantRecord[];
  getTenantById: (tenantId: string) => TenantRecord | undefined;
  addTenant: (payload: CreateTenantPayload) => TenantRecord;
  updateTenantProfile: (tenantId: string, payload: UpdateTenantProfilePayload) => void;
  sendForESignature: (tenantId: string) => Promise<void>;
  renewLease: (tenantId: string, payload: RenewLeasePayload) => void;
  recordNotice: (tenantId: string, payload: RecordNoticePayload) => void;
  archiveTenant: (tenantId: string) => void;
  uploadTenantDocument: (tenantId: string, payload: UploadTenantDocumentPayload) => void;
  upsertTenancyAgreement: (tenantId: string, payload: TenancyAgreementUploadInput) => void;
  removeTenancyAgreement: (tenantId: string) => void;
}

const TenantsStoreContext = createContext<TenantsStoreContextValue | null>(null);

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

export function TenantsStoreProvider({ children }: { children: React.ReactNode }) {
  const [tenants, setTenants] = useState<TenantRecord[]>(INITIAL_TENANTS_DATA);

  const getTenantById = useCallback(
    (tenantId: string) => {
      const normalized = tenantId.toLowerCase();
      return (
        tenants.find(
          (t) =>
            t.id.toLowerCase() === normalized ||
            t.tenantCode.toLowerCase() === normalized
        ) ?? tenants[0]
      );
    },
    [tenants]
  );

  const addTenant = useCallback(
    (payload: CreateTenantPayload): TenantRecord => {
      const today = todayUkLabel();
      const nextNum = 143 + tenants.length;
      const code = `T-${String(nextNum).padStart(6, "0")}`;
      const id = code.toLowerCase();
      const leaseId = `L-${String(800 + tenants.length).padStart(6, "0")}`;
      const property =
        PROPERTY_UNIT_CATALOG.find((p) => p.propertyId === payload.propertyId) ??
        PROPERTY_UNIT_CATALOG[0];
      const fullName = `${payload.firstName.trim()} ${payload.lastName.trim()}`;
      const moveInLabel = formatUkDateLabel(payload.moveInDate);
      const leaseEndLabel = formatUkDateLabel(payload.leaseEndDate);
      const agreementDoc = payload.tenancyAgreement?.name ?? "";

      const initialDocs: TenantDocumentRecord[] = (payload.uploadedDocuments ?? []).map(
        (doc, idx) => ({
          id: `${id}-doc-upload-${idx + 1}`,
          name: doc.name,
          category: doc.category,
          uploadedDate: today,
          uploadedBy: "Current User",
          access: "Confidential",
          fileSize: doc.fileSize,
        })
      );

      if (payload.tenancyAgreement) {
        if (!IS_MOCK_MODE && payload.tenancyAgreement.file) {
          void uploadTenancyAgreementToBackend(payload.tenancyAgreement.file, {
            name: payload.tenancyAgreement.name,
            tenantId: id,
            propertyId: property.propertyId,
            entityReference: `${code} — ${fullName}`,
          });
        }
        initialDocs.unshift({
          id: `${id}-doc-agreement`,
          name: payload.tenancyAgreement.name,
          category: "Tenancy Agreement",
          isTenancyAgreement: true,
          uploadedDate: today,
          uploadedBy: "Current User",
          access: "Confidential",
          fileSize: payload.tenancyAgreement.fileSize,
          previewUrl: payload.tenancyAgreement.previewUrl ?? null,
        });
      }

      const record: TenantRecord = {
        id,
        tenantCode: code,
        status: "Active",
        profile: {
          title: payload.title,
          firstName: payload.firstName.trim(),
          lastName: payload.lastName.trim(),
          fullName,
          dateOfBirth: formatUkDateLabel(payload.dateOfBirth),
          phone: payload.phone.trim(),
          email: payload.email.trim(),
          emergencyContact: {
            name: payload.emergencyName.trim() || "Not provided",
            relationship: payload.emergencyRelationship || "Other",
            phone: payload.emergencyPhone.trim() || "—",
          },
        },
        placement: {
          tenantType: payload.tenantType,
          propertyId: property.propertyId,
          propertyName: property.propertyName,
          postcode: property.postcode,
          unitName: payload.unitName,
          branch: property.branch,
          moveInDate: moveInLabel,
          leaseEndDate: leaseEndLabel,
          monthlyRent: payload.monthlyRent,
          rentFrequency: payload.rentFrequency,
          depositAmount: payload.tenantType === "Council" ? 0 : payload.depositAmount,
          depositSchemeRef:
            payload.depositSchemeRef.trim() ||
            (payload.tenantType === "Council" ? `COUNCIL-GTE-${nextNum}` : "Pending"),
          currentBalance: 0,
          guarantor: payload.guarantor,
          rightToRent: payload.rightToRent,
          leaseId,
          agreementDocument: agreementDoc,
          agreementDocumentUrl: payload.tenancyAgreement?.previewUrl ?? null,
          eSignatureStatus: "Not Sent",
          signedOn: "Pending signature",
          councilAuthority: payload.councilAuthority,
          councilCaseRef: payload.councilCaseRef,
          housingOfficerName: payload.housingOfficerName,
          housingOfficerPhone: payload.housingOfficerPhone,
          linkedLandlordId: payload.linkedLandlordId,
          linkedLandlordName: payload.linkedLandlordName,
        },
        documents: initialDocs,
        tenancyHistory: [
          {
            id: `${id}-hist-1`,
            period: `${moveInLabel} – ${leaseEndLabel}`,
            propertyUnit: `${property.propertyName} / ${payload.unitName}`,
            tenancyType: payload.tenantType,
            rentLabel: `${formatGbpAmount(payload.monthlyRent)} / ${payload.rentFrequency.toLowerCase()}`,
            status: "Current",
            leaseId,
            depositSchemeRef:
              payload.depositSchemeRef.trim() ||
              (payload.tenantType === "Council" ? `COUNCIL-GTE-${nextNum}` : "Pending"),
            notes:
              payload.tenantType === "Council"
                ? `Council placement via ${payload.councilAuthority || "Local Authority"}.`
                : "New Assured Shorthold Tenancy (AST) created.",
          },
        ],
        recordHistory: [
          {
            id: `${id}-ev-1`,
            label: "Tenant record created",
            dateLabel: today,
            recorded: true,
          },
          {
            id: `${id}-ev-2`,
            label: "Tenancy agreement signed",
            dateLabel: "Pending",
            recorded: false,
          },
          {
            id: `${id}-ev-3`,
            label: "Rent details updated",
            dateLabel: today,
            recorded: true,
          },
          {
            id: `${id}-ev-4`,
            label: "Notice / Move-Out recorded",
            dateLabel: "No record",
            recorded: false,
          },
        ],
      };

      setTenants((prev) => [record, ...prev]);
      return record;
    },
    [tenants.length]
  );

  const updateTenantProfile = useCallback(
    (tenantId: string, payload: UpdateTenantProfilePayload) => {
      const today = todayUkLabel();
      setTenants((prev) =>
        prev.map((tenant) => {
          if (tenant.id !== tenantId) return tenant;
          const fullName = `${payload.firstName.trim()} ${payload.lastName.trim()}`;
          return {
            ...tenant,
            status: payload.status,
            profile: {
              ...tenant.profile,
              title: payload.title,
              firstName: payload.firstName.trim(),
              lastName: payload.lastName.trim(),
              fullName,
              dateOfBirth: formatUkDateLabel(payload.dateOfBirth),
              phone: payload.phone.trim(),
              email: payload.email.trim(),
              emergencyContact: {
                name: payload.emergencyName.trim(),
                relationship: payload.emergencyRelationship,
                phone: payload.emergencyPhone.trim(),
              },
            },
            recordHistory: [
              ...tenant.recordHistory.slice(0, -1),
              {
                id: `${tenant.id}-ev-edit-${tenant.recordHistory.length + 1}`,
                label: "Tenant profile updated",
                dateLabel: today,
                recorded: true,
              },
              tenant.recordHistory[tenant.recordHistory.length - 1],
            ],
          };
        })
      );
    },
    []
  );

  const sendForESignature = useCallback(async (tenantId: string) => {
    const today = todayUkLabel();
    const tenant = tenants.find((t) => t.id === tenantId);
    if (!tenant) return;

    if (!IS_MOCK_MODE) {
      const leases = await leasesService.list();
      const matched =
        leases.find(
          (lease) =>
            lease.tenantName.toLowerCase() === tenant.profile.fullName.toLowerCase()
        ) ?? leases[0];
      if (!matched) {
        throw new Error("No lease found to send for e-signature");
      }
      await eSignService.createAgreement({
        entityType: "LEASE",
        entityId: matched.id,
        branchId: matched.branchId,
        title: `${matched.leaseNumber} — ${tenant.profile.fullName}`,
        signers: [
          {
            email: tenant.profile.email,
            name: tenant.profile.fullName,
            role: "SIGNER",
            order: 1,
          },
        ],
        idempotencyKey: `lease-esign-${matched.id}-${tenant.id}`,
      });
    }

    setTenants((prev) =>
      prev.map((row) => {
        if (row.id !== tenantId) return row;
        return {
          ...row,
          placement: {
            ...row.placement,
            eSignatureStatus: "Sent / Pending",
          },
          recordHistory: [
            ...row.recordHistory.slice(0, -1),
            {
              id: `${row.id}-ev-esig-${row.recordHistory.length + 1}`,
              label: "Lease sent for e-signature",
              dateLabel: today,
              recorded: true,
            },
            row.recordHistory[row.recordHistory.length - 1],
          ],
        };
      })
    );
  }, [tenants]);

  const renewLease = useCallback((tenantId: string, payload: RenewLeasePayload) => {
    const today = todayUkLabel();
    const startLabel = formatUkDateLabel(payload.newMoveInDate);
    const endLabel = formatUkDateLabel(payload.newLeaseEndDate);

    setTenants((prev) =>
      prev.map((tenant) => {
        if (tenant.id !== tenantId) return tenant;
        const newLeaseId = `${tenant.placement.leaseId}-R`;
        const archivedHistory = tenant.tenancyHistory.map((h) =>
          h.status === "Current" ? { ...h, status: "Ended" as const } : h
        );
        return {
          ...tenant,
          status: "Active",
          placement: {
            ...tenant.placement,
            moveInDate: startLabel,
            leaseEndDate: endLabel,
            monthlyRent: payload.newMonthlyRent,
            leaseId: newLeaseId,
            eSignatureStatus: "Sent / Pending",
          },
          tenancyHistory: [
            {
              id: `${tenant.id}-hist-${tenant.tenancyHistory.length + 1}`,
              period: `${startLabel} – ${endLabel}`,
              propertyUnit: `${tenant.placement.propertyName} / ${tenant.placement.unitName}`,
              tenancyType: tenant.placement.tenantType,
              rentLabel: `${formatGbpAmount(payload.newMonthlyRent)} / month`,
              status: "Current",
              leaseId: newLeaseId,
              depositSchemeRef: tenant.placement.depositSchemeRef,
              notes: "Lease renewed for a new fixed term.",
            },
            ...archivedHistory,
          ],
          recordHistory: [
            ...tenant.recordHistory.slice(0, -1),
            {
              id: `${tenant.id}-ev-renew-${tenant.recordHistory.length + 1}`,
              label: `Lease renewed until ${endLabel}`,
              dateLabel: today,
              recorded: true,
            },
            tenant.recordHistory[tenant.recordHistory.length - 1],
          ],
        };
      })
    );
  }, []);

  const recordNotice = useCallback((tenantId: string, payload: RecordNoticePayload) => {
    const noticeLabel = formatUkDateLabel(payload.noticeDate);
    const moveOutLabel = formatUkDateLabel(payload.moveOutDate);

    setTenants((prev) =>
      prev.map((tenant) => {
        if (tenant.id !== tenantId) return tenant;
        const updatedHistory = tenant.recordHistory.map((ev) =>
          ev.label === "Notice / Move-Out recorded"
            ? {
                ...ev,
                dateLabel: `${noticeLabel} (Move-out: ${moveOutLabel})`,
                recorded: true,
              }
            : ev
        );
        return {
          ...tenant,
          status: "Notice",
          placement: {
            ...tenant.placement,
            noticeDate: noticeLabel,
            moveOutDate: moveOutLabel,
            noticeReason: payload.reason.trim(),
          },
          recordHistory: updatedHistory,
        };
      })
    );
  }, []);

  const archiveTenant = useCallback((tenantId: string) => {
    const today = todayUkLabel();
    setTenants((prev) =>
      prev.map((tenant) => {
        if (tenant.id !== tenantId) return tenant;
        return {
          ...tenant,
          status: "Archived",
          tenancyHistory: tenant.tenancyHistory.map((h) => ({
            ...h,
            status: "Ended",
          })),
          recordHistory: tenant.recordHistory.map((ev) =>
            ev.label === "Notice / Move-Out recorded" && !ev.recorded
              ? { ...ev, dateLabel: today, recorded: true }
              : ev
          ),
        };
      })
    );
  }, []);

  const uploadTenantDocument = useCallback(
    (tenantId: string, payload: UploadTenantDocumentPayload) => {
      const today = todayUkLabel();
      setTenants((prev) =>
        prev.map((tenant) => {
          if (tenant.id !== tenantId) return tenant;
          const newDoc: TenantDocumentRecord = {
            id: `${tenant.id}-doc-${tenant.documents.length + 1}`,
            name: payload.name,
            category: payload.category,
            uploadedDate: today,
            uploadedBy: "John Doe",
            access: payload.access,
            fileSize: payload.fileSize ?? "850 KB",
          };
          return {
            ...tenant,
            documents: [newDoc, ...tenant.documents],
          };
        })
      );
    },
    []
  );

  const upsertTenancyAgreement = useCallback(
    (tenantId: string, payload: TenancyAgreementUploadInput) => {
      const today = todayUkLabel();
      setTenants((prev) =>
        prev.map((tenant) => {
          if (tenant.id !== tenantId) return tenant;
          const existing = findTenancyAgreementDocument(tenant);
          if (!IS_MOCK_MODE && payload.file) {
            void uploadTenancyAgreementToBackend(payload.file, {
              name: payload.name,
              tenantId: tenant.id,
              propertyId: tenant.placement.propertyId,
              entityReference: `${tenant.tenantCode} — ${tenant.profile.fullName}`,
            });
            if (existing) {
              void deleteTenancyAgreementFromBackend(existing.id);
            }
          }
          const remainingDocs = tenant.documents.filter((d) =>
            existing ? d.id !== existing.id : !d.isTenancyAgreement
          );
          const nextAgreementDoc: TenantDocumentRecord = {
            id: `${tenant.id}-doc-agreement-${Date.now()}`,
            name: payload.name,
            category: "Tenancy Agreement",
            isTenancyAgreement: true,
            uploadedDate: today,
            uploadedBy: "Current User",
            access: "Confidential",
            fileSize: payload.fileSize,
            previewUrl: payload.previewUrl ?? null,
          };
          return {
            ...tenant,
            placement: {
              ...tenant.placement,
              agreementDocument: payload.name,
              agreementDocumentUrl: payload.previewUrl ?? null,
            },
            documents: [nextAgreementDoc, ...remainingDocs],
          };
        })
      );
    },
    []
  );

  const removeTenancyAgreement = useCallback((tenantId: string) => {
    setTenants((prev) =>
      prev.map((tenant) => {
        if (tenant.id !== tenantId) return tenant;
        const existing = findTenancyAgreementDocument(tenant);
        if (existing && !IS_MOCK_MODE) {
          void deleteTenancyAgreementFromBackend(existing.id);
        }
        return {
          ...tenant,
          placement: {
            ...tenant.placement,
            agreementDocument: "",
            agreementDocumentUrl: null,
          },
          documents: existing
            ? tenant.documents.filter((d) => d.id !== existing.id)
            : tenant.documents,
        };
      })
    );
  }, []);

  return (
    <TenantsStoreContext.Provider
      value={{
        tenants,
        getTenantById,
        addTenant,
        updateTenantProfile,
        sendForESignature,
        renewLease,
        recordNotice,
        archiveTenant,
        uploadTenantDocument,
        upsertTenancyAgreement,
        removeTenancyAgreement,
      }}
    >
      {children}
    </TenantsStoreContext.Provider>
  );
}

export function useTenantsStore() {
  const ctx = useContext(TenantsStoreContext);
  if (!ctx) {
    throw new Error("useTenantsStore must be used inside TenantsStoreProvider");
  }
  return ctx;
}
