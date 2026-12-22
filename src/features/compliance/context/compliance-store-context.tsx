"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  COMPLIANCE_PROPERTIES,
  INITIAL_COMPLIANCE_RECORDS,
  buildDefaultReminderRules,
  calculateDaysRemaining,
  formatUkDate,
  todayIsoDate,
  type CertificateDocumentVersion,
  type ComplianceRecord,
  type ComplianceRecordType,
  type ReminderOffsetDays,
} from "@/features/compliance/data/compliance-module-data";
import {
  mapApiComplianceItemToRecord,
  mapUiCertificateTypeToApi,
} from "@/features/compliance/lib/map-api-compliance";
import { IS_MOCK_MODE } from "@/lib/api-client";
import { complianceService } from "@/services/api";
import { useBranch } from "@/hooks/use-branch";

export interface CreateComplianceRecordPayload {
  recordType: ComplianceRecordType;
  certificateType: string;
  propertyId: string;
  unitName: string;
  relatedParty: string;
  relatedPartyRole: "Landlord" | "Tenant" | "Council" | "Contractor";
  issueDate: string;
  expiryDate: string;
  fileName: string;
  fileType: string;
  fileSize: string;
  uploadedBy?: string;
}

export interface ReplaceCertificatePayload {
  issueDate: string;
  expiryDate: string;
  fileName: string;
  fileType: string;
  fileSize: string;
  uploadedBy?: string;
}

interface ComplianceStoreContextValue {
  records: ComplianceRecord[];
  getRecordById: (recordId: string) => ComplianceRecord | undefined;
  createRecord: (payload: CreateComplianceRecordPayload) => ComplianceRecord;
  replaceCertificate: (recordId: string, payload: ReplaceCertificatePayload) => void;
  toggleReminderRule: (
    recordId: string,
    offsetDays: ReminderOffsetDays,
    enabled: boolean
  ) => void;
  updateReminderRecipients: (
    recordId: string,
    offsetDays: ReminderOffsetDays,
    recipients: string[]
  ) => void;
  sendReminderNow: (recordId: string, offsetDays: ReminderOffsetDays) => void;
}

const ComplianceStoreContext = createContext<ComplianceStoreContextValue | null>(null);

export function ComplianceStoreProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { activeBranchId, hasBranchAssignment } = useBranch();
  const [records, setRecords] = useState<ComplianceRecord[]>(
    IS_MOCK_MODE ? INITIAL_COMPLIANCE_RECORDS : []
  );
  const nextSeqRef = useRef<number>(115 + INITIAL_COMPLIANCE_RECORDS.length);
  const usingApi = !IS_MOCK_MODE;

  useEffect(() => {
    if (!usingApi || !hasBranchAssignment) return;
    let active = true;
    complianceService
      .list(activeBranchId === "all" ? undefined : activeBranchId)
      .then((items) => {
        if (!active) return;
        setRecords(items.map(mapApiComplianceItemToRecord));
      })
      .catch(() => {
        if (active) setRecords([]);
      });
    return () => {
      active = false;
    };
  }, [usingApi, hasBranchAssignment, activeBranchId]);

  const getRecordById = useCallback(
    (recordId: string) => {
      const normalized = recordId.toLowerCase();
      return (
        records.find(
          (r) =>
            r.id.toLowerCase() === normalized ||
            r.recordCode.toLowerCase() === normalized
        ) ?? records[0]
      );
    },
    [records]
  );

  const createRecord = useCallback(
    (payload: CreateComplianceRecordPayload): ComplianceRecord => {
      const today = todayIsoDate();
      const nextNum = nextSeqRef.current;
      nextSeqRef.current += 1;
      const prefix = payload.recordType === "Contract" ? "CNT" : "CMP";
      const code = `${prefix}-${String(nextNum).padStart(4, "0")}`;
      const id = code.toLowerCase();
      const prop =
        COMPLIANCE_PROPERTIES.find((p) => p.propertyId === payload.propertyId) ??
        COMPLIANCE_PROPERTIES[0];
      const actor = payload.uploadedBy?.trim() || "Sarah Jenkins";

      if (usingApi) {
        const optimistic = mapApiComplianceItemToRecord({
          id: `temp-${Date.now()}`,
          certificateType: mapUiCertificateTypeToApi(payload.certificateType),
          certificateNumber: code,
          propertyId: payload.propertyId,
          propertyTitle: prop?.propertyName ?? payload.propertyId,
          branchId: "",
          branchName: prop?.branch ?? "London",
          issuedDate: payload.issueDate,
          expiryDate: payload.expiryDate,
          provider: payload.relatedParty,
          status: "Valid",
          documentName: payload.fileName,
        });
        setRecords((prev) => [optimistic, ...prev]);
        void complianceService
          .create({
            certificateType: mapUiCertificateTypeToApi(payload.certificateType),
            certificateNumber: code,
            propertyId: payload.propertyId,
            propertyTitle: prop?.propertyName ?? payload.propertyId,
            branchId: "",
            branchName: prop?.branch ?? "London",
            issuedDate: payload.issueDate,
            expiryDate: payload.expiryDate,
            provider: payload.relatedParty,
            status: "Valid",
            documentName: payload.fileName,
          })
          .then((created) => {
            setRecords((prev) =>
              prev.map((r) =>
                r.id === optimistic.id ? mapApiComplianceItemToRecord(created) : r
              )
            );
          })
          .catch(() => {
            setRecords((prev) => prev.filter((r) => r.id !== optimistic.id));
          });
        return optimistic;
      }

      const doc: CertificateDocumentVersion = {
        id: `${id}-doc-1`,
        fileName: payload.fileName,
        fileType: payload.fileType,
        fileSize: payload.fileSize,
        certificateType: payload.certificateType,
        issueDate: payload.issueDate,
        expiryDate: payload.expiryDate,
        uploadedDate: today,
        uploadedBy: actor,
        isCurrent: true,
      };

      const daysLeft = calculateDaysRemaining(payload.expiryDate);

      const created: ComplianceRecord = {
        id,
        recordCode: code,
        recordType: payload.recordType,
        certificateType: payload.certificateType,
        propertyId: prop.propertyId,
        propertyName: prop.propertyName,
        branch: prop.branch,
        unitName: payload.unitName || "Whole Property",
        relatedParty: payload.relatedParty.trim(),
        relatedPartyRole: payload.relatedPartyRole,
        issueDate: payload.issueDate,
        expiryDate: payload.expiryDate,
        currentDocument: doc,
        documents: [doc],
        renewalHistory: [],
        reminders: buildDefaultReminderRules(id, daysLeft),
        reminderHistory: [],
        auditTrail: [
          {
            id: `${id}-aud-1`,
            action: "Certificate Created",
            detail: `${payload.fileName} uploaded for ${prop.propertyName} (${payload.unitName || "Whole Property"}).`,
            actor,
            timestamp: formatUkDate(today),
          },
        ],
      };

      setRecords((prev) => [created, ...prev]);
      return created;
    },
    [usingApi]
  );


  const replaceCertificate = useCallback(
    (recordId: string, payload: ReplaceCertificatePayload) => {
      const today = todayIsoDate();
      const actor = payload.uploadedBy?.trim() || "Sarah Jenkins";

      setRecords((prev) =>
        prev.map((record) => {
          if (record.id !== recordId) return record;

          const archivedPrevDoc: CertificateDocumentVersion = {
            ...record.currentDocument,
            isCurrent: false,
          };

          const newCurrentDoc: CertificateDocumentVersion = {
            id: `${record.id}-doc-${record.documents.length + 1}`,
            fileName: payload.fileName,
            fileType: payload.fileType,
            fileSize: payload.fileSize,
            certificateType: record.certificateType,
            issueDate: payload.issueDate,
            expiryDate: payload.expiryDate,
            uploadedDate: today,
            uploadedBy: actor,
            isCurrent: true,
          };

          const updatedDocuments: CertificateDocumentVersion[] = [
            newCurrentDoc,
            ...record.documents.map((doc) => ({ ...doc, isCurrent: false })),
          ];

          const newRenewalEntry = {
            id: `${record.id}-ren-${record.renewalHistory.length + 1}`,
            issueDate: archivedPrevDoc.issueDate,
            expiryDate: archivedPrevDoc.expiryDate,
            previousDocument: archivedPrevDoc,
            updatedBy: actor,
            renewalDate: today,
          };

          const newDaysLeft = calculateDaysRemaining(payload.expiryDate);

          return {
            ...record,
            issueDate: payload.issueDate,
            expiryDate: payload.expiryDate,
            currentDocument: newCurrentDoc,
            documents: updatedDocuments,
            renewalHistory: [newRenewalEntry, ...record.renewalHistory],
            reminders: buildDefaultReminderRules(record.id, newDaysLeft),
            auditTrail: [
              {
                id: `${record.id}-aud-${record.auditTrail.length + 1}`,
                action: "Certificate Replaced & Renewed",
                detail: `Uploaded ${payload.fileName} (valid ${formatUkDate(payload.issueDate)} – ${formatUkDate(payload.expiryDate)}). Previous document ${archivedPrevDoc.fileName} preserved in Renewals History.`,
                actor,
                timestamp: formatUkDate(today),
              },
              ...record.auditTrail,
            ],
          };
        })
      );
    },
    []
  );

  const toggleReminderRule = useCallback(
    (recordId: string, offsetDays: ReminderOffsetDays, enabled: boolean) => {
      const today = formatUkDate(todayIsoDate());
      setRecords((prev) =>
        prev.map((record) => {
          if (record.id !== recordId) return record;
          const target = record.reminders.find((r) => r.offsetDays === offsetDays);
          return {
            ...record,
            reminders: record.reminders.map((r) =>
              r.offsetDays === offsetDays ? { ...r, enabled } : r
            ),
            auditTrail: [
              {
                id: `${record.id}-aud-${record.auditTrail.length + 1}`,
                action: enabled ? "Reminder Enabled" : "Reminder Disabled",
                detail: `Reminder "${target?.label ?? `${offsetDays} days`}" ${enabled ? "enabled" : "disabled"}.`,
                actor: "Sarah Jenkins",
                timestamp: today,
              },
              ...record.auditTrail,
            ],
          };
        })
      );
    },
    []
  );

  const updateReminderRecipients = useCallback(
    (recordId: string, offsetDays: ReminderOffsetDays, recipients: string[]) => {
      const today = formatUkDate(todayIsoDate());
      setRecords((prev) =>
        prev.map((record) => {
          if (record.id !== recordId) return record;
          const target = record.reminders.find((r) => r.offsetDays === offsetDays);
          return {
            ...record,
            reminders: record.reminders.map((r) =>
              r.offsetDays === offsetDays ? { ...r, recipients } : r
            ),
            auditTrail: [
              {
                id: `${record.id}-aud-${record.auditTrail.length + 1}`,
                action: "Reminder Recipients Updated",
                detail: `Updated recipients for "${target?.label ?? `${offsetDays} days`}" to ${recipients.join(", ") || "None"}.`,
                actor: "Sarah Jenkins",
                timestamp: today,
              },
              ...record.auditTrail,
            ],
          };
        })
      );
    },
    []
  );

  const sendReminderNow = useCallback(
    (recordId: string, offsetDays: ReminderOffsetDays) => {
      const today = formatUkDate(todayIsoDate());
      setRecords((prev) =>
        prev.map((record) => {
          if (record.id !== recordId) return record;
          const rule = record.reminders.find((r) => r.offsetDays === offsetDays);
          if (!rule) return record;
          return {
            ...record,
            reminders: record.reminders.map((r) =>
              r.offsetDays === offsetDays ? { ...r, sent: true, sentAt: today } : r
            ),
            reminderHistory: [
              {
                id: `${record.id}-remlog-${record.reminderHistory.length + 1}`,
                offsetLabel: rule.label,
                recipients: rule.recipients,
                sentAt: today,
                sentBy: "Sarah Jenkins",
                channel: "Email",
                status: "Sent",
              },
              ...record.reminderHistory,
            ],
            auditTrail: [
              {
                id: `${record.id}-aud-${record.auditTrail.length + 1}`,
                action: "Expiry Reminder Sent",
                detail: `Dispatched "${rule.label}" reminder to ${rule.recipients.join(", ")}.`,
                actor: "Sarah Jenkins",
                timestamp: today,
              },
              ...record.auditTrail,
            ],
          };
        })
      );
    },
    []
  );

  return (
    <ComplianceStoreContext.Provider
      value={{
        records,
        getRecordById,
        createRecord,
        replaceCertificate,
        toggleReminderRule,
        updateReminderRecipients,
        sendReminderNow,
      }}
    >
      {children}
    </ComplianceStoreContext.Provider>
  );
}

export function useComplianceStore() {
  const ctx = useContext(ComplianceStoreContext);
  if (!ctx) {
    throw new Error("useComplianceStore must be used inside ComplianceStoreProvider");
  }
  return ctx;
}
