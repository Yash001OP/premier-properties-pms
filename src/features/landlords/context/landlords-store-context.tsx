"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { API_BASE_URL, IS_MOCK_MODE } from "@/lib/api-client";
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
  const [landlords, setLandlords] = useState<LandlordRecord[]>(INITIAL_LANDLORDS_DATA);

  const getLandlordById = useCallback(
    (landlordId: string) => {
      const normalized = landlordId.toLowerCase();
      return (
        landlords.find(
          (l) =>
            l.id.toLowerCase() === normalized ||
            l.landlordCode.toLowerCase() === normalized
        ) ?? landlords[0]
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
        if (!IS_MOCK_MODE && doc.file) {
          void uploadLandlordFileToBackend(doc.file, {
            name: doc.name,
            category: doc.slot,
            landlordId: id,
            entityReference: `${code} — ${payload.fullName.trim()}`,
          });
        }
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

      setLandlords((prev) => [newRecord, ...prev]);
      return newRecord;
    },
    [landlords.length]
  );

  const updateLandlord = useCallback(
    (landlordId: string, payload: UpdateLandlordPayload) => {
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
      setLandlords((prev) =>
        prev.map((item) => (item.id === landlordId ? { ...item, status } : item))
      );
    },
    []
  );

  const uploadLandlordDocument = useCallback(
    (landlordId: string, payload: UploadLandlordDocumentPayload) => {
      const today = todayUkLabel();
      setLandlords((prev) =>
        prev.map((item) => {
          if (item.id !== landlordId) return item;
          const nextDoc: LandlordDocumentRecord = {
            id: `${item.id}-doc-${Date.now()}-${item.documents.length + 1}`,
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
