"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { API_BASE_URL, IS_MOCK_MODE } from "@/lib/api-client";
import { useBranch } from "@/hooks/use-branch";
import { filesService, landlordsService, propertiesService } from "@/services/api";
import { mapApiLandlordToRecord } from "@/features/landlords/lib/map-api-landlord";
import {
  INITIAL_LANDLORDS_DATA,
  inferBranchFromAddress,
  inferLandlordVerificationSlot,
  maskAccountNumber,
  maskSortCode,
  type LandlordBranch,
  type LandlordDocumentCategory,
  type LandlordDocumentRecord,
  type LandlordEntityType,
  type LandlordRecord,
  type LandlordRecordStatus,
  type LandlordVerificationDocSlot,
} from "@/features/landlords/data/landlords-module-data";

export interface VerificationDocInput {
  slot: LandlordVerificationDocSlot;
  name: string;
  fileSize: string;
  previewUrl?: string | null;
  file?: File;
  linkedTenancyId?: string | null;
  notes?: string;
}

async function uploadLandlordFileToBackend(
  file: File,
  meta: {
    name: string;
    category: string;
    landlordId: string;
    entityReference: string;
    branchId?: string;
  }
): Promise<{ id?: string; webViewUrl?: string | null } | null> {
  if (IS_MOCK_MODE) return null;
  const form = new FormData();
  form.append("file", file);
  form.append("name", meta.name);
  form.append("category", meta.category);
  form.append("entityType", "Landlord");
  form.append("ownerId", meta.landlordId);
  form.append("entityReference", meta.entityReference);
  if (meta.branchId) form.append("branchId", meta.branchId);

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

async function deleteLandlordFileFromBackend(documentId: string): Promise<void> {
  if (IS_MOCK_MODE) return;
  await fetch(`${API_BASE_URL}/files/${encodeURIComponent(documentId)}`, {
    method: "DELETE",
    credentials: "include",
  }).catch(() => {});
}

export interface CreateLandlordPayload {
  landlordType: LandlordEntityType;
  fullName: string;
  companyRegistrationNumber?: string;
  primaryContactName?: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  townCity: string;
  postcode: string;
  accountName: string;
  bankName: string;
  sortCode: string;
  accountNumber: string;
  verificationDocuments?: VerificationDocInput[];
}

export interface UpdateLandlordPayload {
  landlordType: LandlordEntityType;
  fullName: string;
  companyRegistrationNumber?: string;
  primaryContactName?: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  townCity: string;
  postcode: string;
  branch: LandlordBranch;
  status: LandlordRecordStatus;
  bankName: string;
  accountHolder: string;
}

export interface UploadLandlordDocumentPayload {
  name: string;
  category: LandlordDocumentCategory;
  verificationSlot?: LandlordVerificationDocSlot;
  fileSize: string;
  notes?: string;
  previewUrl?: string | null;
  linkedTenancyId?: string | null;
  file?: File;
}

interface LandlordsStoreContextValue {
  landlords: LandlordRecord[];
  landlordsReady: boolean;
  getLandlordById: (landlordId: string) => LandlordRecord | undefined;
  addLandlord: (payload: CreateLandlordPayload) => LandlordRecord;
  updateLandlord: (landlordId: string, payload: UpdateLandlordPayload) => void;
  setLandlordStatus: (landlordId: string, status: LandlordRecordStatus) => void;
  uploadLandlordDocument: (
    landlordId: string,
    payload: UploadLandlordDocumentPayload
  ) => void;
  upsertVerificationDocument: (
    landlordId: string,
    payload: VerificationDocInput
  ) => void;
  removeLandlordDocument: (landlordId: string, documentId: string) => void;
}

const LandlordsStoreContext = createContext<LandlordsStoreContextValue | null>(null);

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

export function LandlordsStoreProvider({ children }: { children: React.ReactNode }) {
  const { activeBranchId, hasBranchAssignment, branches } = useBranch();
  const [landlords, setLandlords] = useState<LandlordRecord[]>(
    IS_MOCK_MODE ? INITIAL_LANDLORDS_DATA : []
  );
  const [landlordsReady, setLandlordsReady] = useState(IS_MOCK_MODE);

  useEffect(() => {
    if (IS_MOCK_MODE || !hasBranchAssignment) {
      if (IS_MOCK_MODE) setLandlordsReady(true);
      return;
    }
    let active = true;
    setLandlordsReady(false);
    const branchId = activeBranchId === "all" ? undefined : activeBranchId;
    Promise.all([
      landlordsService.list(branchId),
      propertiesService.list(branchId),
      filesService.list(branchId).catch(() => []),
    ])
      .then(([rows, properties, documents]) => {
        if (!active) return;
        setLandlords(rows.map((row) => mapApiLandlordToRecord(row, properties, documents)));
      })
      .catch(() => {
        if (active) setLandlords([]);
      })
      .finally(() => {
        if (active) setLandlordsReady(true);
      });
    return () => {
      active = false;
    };
  }, [activeBranchId, hasBranchAssignment]);

  const getLandlordById = useCallback(
    (landlordId: string) => {
      const normalized = landlordId.toLowerCase();
      return (
        landlords.find(
          (l) =>
            l.id.toLowerCase() === normalized ||
            l.landlordCode.toLowerCase() === normalized
        ) ?? (IS_MOCK_MODE ? landlords[0] : undefined)
      );
    },
    [landlords]
  );

  const addLandlord = useCallback(
    (payload: CreateLandlordPayload): LandlordRecord => {
      const nextNum = 149 + landlords.length;
      const code = `L-${String(nextNum).padStart(6, "0")}`;
      const id = code.toLowerCase();
      const branch = inferBranchFromAddress(payload.townCity, payload.postcode);

      const today = todayUkLabel();
      const initialVerificationDocs: LandlordDocumentRecord[] = (
        payload.verificationDocuments ?? []
      ).map((doc, idx) => {
        const docId = `${id}-ver-${idx + 1}`;
        return {
          id: docId,
          name: doc.name,
          category: doc.slot,
          verificationSlot: doc.slot,
          uploadedDate: today,
          uploadedBy: "Current User",
          access: "Confidential",
          fileSize: doc.fileSize,
          previewUrl: doc.previewUrl ?? null,
          linkedTenancyId: doc.linkedTenancyId ?? null,
          notes: doc.notes?.trim() || undefined,
        };
      });

      const newRecord: LandlordRecord = {
        id,
        landlordCode: code,
        branch,
        status: "Active",
        profile: {
          landlordType: payload.landlordType,
          fullName: payload.fullName.trim(),
          companyRegistrationNumber: payload.companyRegistrationNumber?.trim() || undefined,
          primaryContactName: payload.primaryContactName?.trim() || undefined,
          email: payload.email.trim(),
          phone: payload.phone.trim(),
          address: {
            line1: payload.addressLine1.trim(),
            line2: payload.addressLine2?.trim() || undefined,
            townCity: payload.townCity.trim(),
            postcode: payload.postcode.trim().toUpperCase(),
          },
        },
        bankDetails: {
          bankName: payload.bankName.trim(),
          accountHolder: payload.accountName.trim(),
          maskedAccountNumber: maskAccountNumber(payload.accountNumber),
          maskedSortCode: maskSortCode(payload.sortCode),
          confidential: true,
        },
        linkedProperties: [],
        guaranteedRentAgreement: null,
        documents: initialVerificationDocs,
      };

      if (!IS_MOCK_MODE) {
        const branchId =
          branches.find((b) => b.id === activeBranchId)?.id ??
          branches[0]?.id;
        if (branchId) {
          const end = new Date();
          end.setFullYear(end.getFullYear() + 1);
          void landlordsService
            .create({
              name: payload.fullName.trim(),
              companyName:
                payload.landlordType === "Company" ? payload.fullName.trim() : null,
              email: payload.email.trim(),
              phone: payload.phone.trim(),
              postalAddress: `${payload.addressLine1.trim()}, ${payload.townCity.trim()} ${payload.postcode.trim()}`,
              branchId,
              contractType: "Full Management",
              contractEndDate: end.toISOString().slice(0, 10),
              status: "Active",
              bankDetails: {
                accountName: payload.accountName.trim(),
                sortCode: payload.sortCode.trim(),
                accountNumber: payload.accountNumber.trim(),
              },
            })
            .then(async (created) => {
              const uploadedDocs: LandlordDocumentRecord[] = [];
              for (const doc of payload.verificationDocuments ?? []) {
                if (!doc.file) continue;
                const uploaded = await uploadLandlordFileToBackend(doc.file, {
                  name: doc.name,
                  category: doc.slot,
                  landlordId: created.id,
                  entityReference: `${created.code} — ${created.name}`,
                  branchId,
                });
                if (uploaded?.id) {
                  uploadedDocs.push({
                    id: uploaded.id,
                    name: doc.name,
                    category: doc.slot,
                    verificationSlot: doc.slot,
                    uploadedDate: today,
                    uploadedBy: "Current User",
                    access: "Confidential",
                    fileSize: doc.fileSize,
                    previewUrl:
                      uploaded.webViewUrl ?? `/api/v1/files/${uploaded.id}/download`,
                  });
                }
              }
              setLandlords((prev) => [
                {
                  ...mapApiLandlordToRecord(created),
                  documents: uploadedDocs,
                },
                ...prev.filter((item) => item.id !== created.id && item.id !== id),
              ]);
            })
            .catch(() => {});
        }
      }

      setLandlords((prev) => [newRecord, ...prev]);
      return newRecord;
    },
    [activeBranchId, branches, landlords.length]
  );

  const updateLandlord = useCallback(
    (landlordId: string, payload: UpdateLandlordPayload) => {
      if (!IS_MOCK_MODE) {
        void landlordsService
          .update(landlordId, {
            name: payload.fullName.trim(),
            email: payload.email.trim(),
            phone: payload.phone.trim(),
            postalAddress: `${payload.addressLine1.trim()}, ${payload.townCity.trim()} ${payload.postcode.trim()}`,
            status: payload.status === "Archived" ? "Inactive" : "Active",
          })
          .catch(() => {});
      }
      setLandlords((prev) =>
        prev.map((item) => {
          if (item.id !== landlordId) return item;
          return {
            ...item,
            branch: payload.branch,
            status: payload.status,
            profile: {
              landlordType: payload.landlordType,
              fullName: payload.fullName.trim(),
              companyRegistrationNumber:
                payload.companyRegistrationNumber?.trim() || undefined,
              primaryContactName: payload.primaryContactName?.trim() || undefined,
              email: payload.email.trim(),
              phone: payload.phone.trim(),
              address: {
                line1: payload.addressLine1.trim(),
                line2: payload.addressLine2?.trim() || undefined,
                townCity: payload.townCity.trim(),
                postcode: payload.postcode.trim().toUpperCase(),
              },
            },
            bankDetails: {
              ...item.bankDetails,
              bankName: payload.bankName.trim(),
              accountHolder: payload.accountHolder.trim(),
            },
          };
        })
      );
    },
    []
  );

  const setLandlordStatus = useCallback(
    (landlordId: string, status: LandlordRecordStatus) => {
      if (!IS_MOCK_MODE) {
        void landlordsService
          .update(landlordId, { status: status === "Archived" ? "Inactive" : "Active" })
          .catch(() => {});
      }
      setLandlords((prev) =>
        prev.map((item) => (item.id === landlordId ? { ...item, status } : item))
      );
    },
    []
  );

  const uploadLandlordDocument = useCallback(
    (landlordId: string, payload: UploadLandlordDocumentPayload) => {
      const today = todayUkLabel();
      const tempId = `${landlordId}-doc-${Date.now()}`;
      if (!IS_MOCK_MODE && payload.file) {
        void uploadLandlordFileToBackend(payload.file, {
          name: payload.name,
          category: payload.category,
          landlordId,
          entityReference: landlordId,
        }).then((uploaded) => {
          if (!uploaded?.id) return;
          setLandlords((prev) =>
            prev.map((item) => {
              if (item.id !== landlordId) return item;
              return {
                ...item,
                documents: item.documents.map((doc) =>
                  doc.id === tempId
                    ? {
                        ...doc,
                        id: uploaded.id as string,
                        previewUrl:
                          uploaded.webViewUrl ??
                          `/api/v1/files/${uploaded.id}/download`,
                      }
                    : doc
                ),
              };
            })
          );
        });
      }
      setLandlords((prev) =>
        prev.map((item) => {
          if (item.id !== landlordId) return item;
          const nextDoc: LandlordDocumentRecord = {
            id: tempId,
            name: payload.name,
            category: payload.category,
            verificationSlot: payload.verificationSlot,
            uploadedDate: today,
            uploadedBy: "Current User",
            access: "Confidential",
            fileSize: payload.fileSize,
            notes: payload.notes?.trim() || undefined,
            previewUrl: payload.previewUrl ?? null,
            linkedTenancyId: payload.linkedTenancyId ?? null,
          };
          return {
            ...item,
            documents: [nextDoc, ...item.documents],
          };
        })
      );
    },
    []
  );

  const upsertVerificationDocument = useCallback(
    (landlordId: string, payload: VerificationDocInput) => {
      const today = todayUkLabel();
      if (!IS_MOCK_MODE && payload.file) {
        void uploadLandlordFileToBackend(payload.file, {
          name: payload.name,
          category: payload.slot,
          landlordId,
          entityReference: landlordId,
        });
      }
      setLandlords((prev) =>
        prev.map((item) => {
          if (item.id !== landlordId) return item;
          const remainingDocs = item.documents.filter((doc) => {
            const existingSlot = inferLandlordVerificationSlot(doc);
            if (existingSlot === payload.slot) {
              if (!IS_MOCK_MODE) {
                void deleteLandlordFileFromBackend(doc.id);
              }
              return false;
            }
            return true;
          });
          const nextDoc: LandlordDocumentRecord = {
            id: `${item.id}-ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: payload.name,
            category: payload.slot,
            verificationSlot: payload.slot,
            uploadedDate: today,
            uploadedBy: "Current User",
            access: "Confidential",
            fileSize: payload.fileSize,
            previewUrl: payload.previewUrl ?? null,
            linkedTenancyId: payload.linkedTenancyId ?? null,
            notes: payload.notes?.trim() || undefined,
          };
          return {
            ...item,
            documents: [nextDoc, ...remainingDocs],
          };
        })
      );
    },
    []
  );

  const removeLandlordDocument = useCallback((landlordId: string, documentId: string) => {
    if (!IS_MOCK_MODE) {
      void deleteLandlordFileFromBackend(documentId);
    }
    setLandlords((prev) =>
      prev.map((item) => {
        if (item.id !== landlordId) return item;
        return {
          ...item,
          documents: item.documents.filter((d) => d.id !== documentId),
        };
      })
    );
  }, []);

  return (
    <LandlordsStoreContext.Provider
      value={{
        landlords,
        landlordsReady,
        getLandlordById,
        addLandlord,
        updateLandlord,
        setLandlordStatus,
        uploadLandlordDocument,
        upsertVerificationDocument,
        removeLandlordDocument,
      }}
    >
      {children}
    </LandlordsStoreContext.Provider>
  );
}

export function useLandlordsStore() {
  const ctx = useContext(LandlordsStoreContext);
  if (!ctx) {
    throw new Error("useLandlordsStore must be used inside LandlordsStoreProvider");
  }
  return ctx;
}
