"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { API_BASE_URL, IS_MOCK_MODE } from "@/lib/api-client";
import { useBranch } from "@/hooks/use-branch";
import { filesService, notificationsService } from "@/services/api";
import {
  mapApiDocumentToFileRecord,
  mapManagedFileTypeToApiCategory,
} from "@/features/documents/lib/map-api-document";
import type { NotificationItem } from "@/types/entities";
import {
  INITIAL_FILES_RECORDS,
  INITIAL_KPI_BASELINE,
  INITIAL_NOTIFICATIONS_DATA,
  type FileRepositoryRecord,
  type FilesBranch,
  type LinkedRecordType,
  type ManagedFileType,
  type NotificationRecord,
  type TemplateCategory,
} from "@/features/documents/data/files-notifications-data";

export interface UploadFilePayload {
  fileName: string;
  extension: FileRepositoryRecord["extension"];
  fileSize: string;
  fileType: ManagedFileType;
  linkedType: LinkedRecordType;
  linkedLabel: string;
  linkedHref?: string;
  propertyId?: string;
  propertyName?: string;
  unitName?: string;
  tenantName?: string;
  landlordName?: string;
  maintenanceJobId?: string;
  branch: FilesBranch;
  accessRoles: string[];
  notes?: string;
  previewUrl?: string;
  file?: File;
  branchId?: string;
}

export interface UpsertTemplatePayload {
  templateName: string;
  templateCategory: TemplateCategory;
  description: string;
  fileName: string;
  fileSize: string;
  branch: FilesBranch;
  accessRoles: string[];
  status: "Active" | "Draft" | "Archived";
}

interface FilesNotificationsContextValue {
  files: FileRepositoryRecord[];
  templates: FileRepositoryRecord[];
  notifications: NotificationRecord[];
  unreadCount: number;
  dailyDigestEnabled: boolean;
  kpis: {
    allFiles: number;
    templates: number;
    propertyFiles: number;
    tenantFiles: number;
    landlordFiles: number;
    maintenanceFiles: number;
  };
  uploadFile: (payload: UploadFilePayload) => FileRepositoryRecord;
  updateFileMetadata: (
    fileId: string,
    patch: Partial<
      Pick<
        FileRepositoryRecord,
        | "fileName"
        | "fileType"
        | "linkedType"
        | "linkedLabel"
        | "branch"
        | "notes"
      >
    >
  ) => void;
  replaceFileBinary: (
    fileId: string,
    replacement: {
      fileName: string;
      extension: FileRepositoryRecord["extension"];
      fileSize: string;
      previewUrl?: string;
    }
  ) => void;
  updateFilePermissions: (fileId: string, accessRoles: string[]) => void;
  deleteFile: (fileId: string) => void;
  bulkDeleteFiles: (fileIds: string[]) => void;
  addTemplate: (payload: UpsertTemplatePayload) => FileRepositoryRecord;
  updateTemplate: (templateId: string, payload: UpsertTemplatePayload) => void;
  markNotificationRead: (notificationId: string) => void;
  toggleNotificationRead: (notificationId: string) => void;
  markAllNotificationsRead: () => void;
  setDailyDigestEnabled: (enabled: boolean) => void;
}

const FilesNotificationsContext =
  createContext<FilesNotificationsContextValue | null>(null);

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

function inferKpiBucket(
  fileType: ManagedFileType,
  linkedType: LinkedRecordType
): FileRepositoryRecord["kpiBucket"] {
  if (fileType === "Template") return "template";
  if (linkedType === "Maintenance Job" || linkedType === "Contractor") {
    return "maintenance";
  }
  if (linkedType === "Tenant") return "tenant";
  if (linkedType === "Landlord") return "landlord";
  return "property";
}

const INITIAL_BUCKET_COUNTS = INITIAL_FILES_RECORDS.reduce(
  (acc, item) => {
    acc[item.kpiBucket] += 1;
    if (item.kpiBucket !== "template") acc.nonTemplate += 1;
    return acc;
  },
  {
    template: 0,
    property: 0,
    tenant: 0,
    landlord: 0,
    maintenance: 0,
    nonTemplate: 0,
  }
);

function mapNotificationItem(item: NotificationItem): NotificationRecord {
  const category =
    item.category === "Compliance"
      ? "Expiring Certificates"
      : item.category === "Finance"
        ? "Overdue Rent"
        : item.category === "Maintenance"
          ? "Maintenance"
          : item.category === "Tenancy"
            ? "Lease / Contract Expiries"
            : "Other";
  return {
    id: item.id,
    category,
    badgeLabel: item.category,
    title: item.title,
    description: item.message,
    relatedLabel: item.category,
    viewRecordHref: item.href,
    recipientDepartment: "Operations",
    dateTimeLabel: item.timestamp,
    read: item.read,
    severity:
      item.severity === "critical"
        ? "danger"
        : item.severity === "warning"
          ? "warning"
          : item.severity === "success"
            ? "success"
            : "info",
    detailsSummary: item.message,
  };
}

export function FilesNotificationsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { activeBranchId, hasBranchAssignment } = useBranch();
  const [files, setFiles] = useState<FileRepositoryRecord[]>(
    IS_MOCK_MODE ? INITIAL_FILES_RECORDS : []
  );
  const nextFileSeqRef = useRef<number>(27 + INITIAL_FILES_RECORDS.length);
  const [notifications, setNotifications] = useState<NotificationRecord[]>(
    IS_MOCK_MODE ? INITIAL_NOTIFICATIONS_DATA : []
  );

  useEffect(() => {
    if (IS_MOCK_MODE || !hasBranchAssignment) return;
    let active = true;
    const branchId = activeBranchId === "all" ? undefined : activeBranchId;
    Promise.all([filesService.list(branchId), notificationsService.list()])
      .then(([docs, notes]) => {
        if (!active) return;
        setFiles(docs.map(mapApiDocumentToFileRecord));
        setNotifications(notes.map(mapNotificationItem));
      })
      .catch(() => {
        if (!active) return;
        setFiles([]);
        setNotifications([]);
      });
    return () => {
      active = false;
    };
  }, [activeBranchId, hasBranchAssignment]);
  const [dailyDigestEnabled, setDailyDigestEnabled] = useState(false);

  const templates = useMemo(
    () => files.filter((f) => f.fileType === "Template" || f.kpiBucket === "template"),
    [files]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const kpis = useMemo(() => {
    const counts = files.reduce(
      (acc, item) => {
        acc[item.kpiBucket] += 1;
        if (item.kpiBucket !== "template") acc.nonTemplate += 1;
        return acc;
      },
      {
        template: 0,
        property: 0,
        tenant: 0,
        landlord: 0,
        maintenance: 0,
        nonTemplate: 0,
      }
    );

    const propertyFiles = IS_MOCK_MODE
      ? Math.max(
          0,
          INITIAL_KPI_BASELINE.propertyFiles + (counts.property - INITIAL_BUCKET_COUNTS.property)
        )
      : counts.property;
    const tenantFiles = IS_MOCK_MODE
      ? Math.max(
          0,
          INITIAL_KPI_BASELINE.tenantFiles + (counts.tenant - INITIAL_BUCKET_COUNTS.tenant)
        )
      : counts.tenant;
    const landlordFiles = IS_MOCK_MODE
      ? Math.max(
          0,
          INITIAL_KPI_BASELINE.landlordFiles + (counts.landlord - INITIAL_BUCKET_COUNTS.landlord)
        )
      : counts.landlord;
    const maintenanceFiles = IS_MOCK_MODE
      ? Math.max(
          0,
          INITIAL_KPI_BASELINE.maintenanceFiles +
            (counts.maintenance - INITIAL_BUCKET_COUNTS.maintenance)
        )
      : counts.maintenance;
    const templateCount = IS_MOCK_MODE
      ? Math.max(
          0,
          INITIAL_KPI_BASELINE.templates + (counts.template - INITIAL_BUCKET_COUNTS.template)
        )
      : counts.template;

    return {
      allFiles: propertyFiles + tenantFiles + landlordFiles + maintenanceFiles,
      templates: templateCount,
      propertyFiles,
      tenantFiles,
      landlordFiles,
      maintenanceFiles,
    };
  }, [files]);

  const uploadFile = useCallback(
    (payload: UploadFilePayload): FileRepositoryRecord => {
      if (!IS_MOCK_MODE && payload.file) {
        const form = new FormData();
        form.append("file", payload.file);
        form.append("name", payload.fileName);
        form.append("category", mapManagedFileTypeToApiCategory(payload.fileType));
        form.append(
          "entityType",
          payload.linkedType === "Tenant" || payload.linkedType === "Landlord"
            ? payload.linkedType
            : "Property"
        );
        if (payload.propertyId) form.append("propertyId", payload.propertyId);
        if (payload.branchId) form.append("branchId", payload.branchId);
        form.append("entityReference", payload.linkedLabel);
        void fetch(`${API_BASE_URL}/files`, {
          method: "POST",
          credentials: "include",
          body: form,
        })
          .then(async (response) => {
            if (!response.ok) return;
            const json = (await response.json()) as { data?: { id: string } };
            const branchId = activeBranchId === "all" ? undefined : activeBranchId;
            const docs = await filesService.list(branchId);
            setFiles(docs.map(mapApiDocumentToFileRecord));
            return json;
          })
          .catch(() => {});
      }
      const nextNum = nextFileSeqRef.current;
      nextFileSeqRef.current += 1;
      const id = `file-${String(nextNum).padStart(3, "0")}`;
      if (!IS_MOCK_MODE) {
        return {
          id,
          documentRef: `DOC-2026-${String(nextNum).padStart(3, "0")}`,
          fileName: payload.fileName,
          extension: payload.extension,
          fileSize: payload.fileSize,
          fileType: payload.fileType,
          linkedType: payload.linkedType,
          linkedLabel: payload.linkedLabel,
          linkedHref: payload.linkedHref,
          propertyId: payload.propertyId,
          propertyName: payload.propertyName,
          unitName: payload.unitName,
          tenantName: payload.tenantName,
          landlordName: payload.landlordName,
          maintenanceJobId: payload.maintenanceJobId,
          branch: payload.branch,
          uploadedOn: todayUkLabel(),
          uploadedBy: "Current User",
          accessRoles:
            payload.accessRoles.length > 0 ? payload.accessRoles : ["Authorised Users"],
          notes: payload.notes?.trim() || undefined,
          previewUrl: payload.previewUrl,
          kpiBucket: inferKpiBucket(payload.fileType, payload.linkedType),
        };
      }
      const record: FileRepositoryRecord = {
        id,
        documentRef: `DOC-2026-${String(nextNum).padStart(3, "0")}`,
        fileName: payload.fileName,
        extension: payload.extension,
        fileSize: payload.fileSize,
        fileType: payload.fileType,
        linkedType: payload.linkedType,
        linkedLabel: payload.linkedLabel,
        linkedHref: payload.linkedHref,
        propertyId: payload.propertyId,
        propertyName: payload.propertyName,
        unitName: payload.unitName,
        tenantName: payload.tenantName,
        landlordName: payload.landlordName,
        maintenanceJobId: payload.maintenanceJobId,
        branch: payload.branch,
        uploadedOn: todayUkLabel(),
        uploadedBy: "Sarah Jenkins",
        accessRoles:
          payload.accessRoles.length > 0 ? payload.accessRoles : ["Authorised Users"],
        notes: payload.notes?.trim() || undefined,
        previewUrl: payload.previewUrl,
        kpiBucket: inferKpiBucket(payload.fileType, payload.linkedType),
      };
      setFiles((prev) => [record, ...prev]);
      return record;
    },
    [activeBranchId]
  );

  const updateFileMetadata = useCallback(
    (
      fileId: string,
      patch: Partial<
        Pick<
          FileRepositoryRecord,
          | "fileName"
          | "fileType"
          | "linkedType"
          | "linkedLabel"
          | "branch"
          | "notes"
        >
      >
    ) => {
      setFiles((prev) =>
        prev.map((item) => {
          if (item.id !== fileId) return item;
          const nextFileType = patch.fileType ?? item.fileType;
          const nextLinkedType = patch.linkedType ?? item.linkedType;
          return {
            ...item,
            ...patch,
            kpiBucket: inferKpiBucket(nextFileType, nextLinkedType),
          };
        })
      );
    },
    []
  );

  const replaceFileBinary = useCallback(
    (
      fileId: string,
      replacement: {
        fileName: string;
        extension: FileRepositoryRecord["extension"];
        fileSize: string;
        previewUrl?: string;
      }
    ) => {
      setFiles((prev) =>
        prev.map((item) =>
          item.id === fileId
            ? {
                ...item,
                fileName: replacement.fileName,
                extension: replacement.extension,
                fileSize: replacement.fileSize,
                previewUrl: replacement.previewUrl ?? item.previewUrl,
                uploadedOn: todayUkLabel(),
                uploadedBy: "Sarah Jenkins",
              }
            : item
        )
      );
    },
    []
  );

  const updateFilePermissions = useCallback(
    (fileId: string, accessRoles: string[]) => {
      setFiles((prev) =>
        prev.map((item) =>
          item.id === fileId
            ? {
                ...item,
                accessRoles:
                  accessRoles.length > 0 ? accessRoles : ["Authorised Users"],
              }
            : item
        )
      );
    },
    []
  );

  const deleteFile = useCallback((fileId: string) => {
    if (!IS_MOCK_MODE) {
      void filesService.remove(fileId).catch(() => {});
    }
    setFiles((prev) => prev.filter((item) => item.id !== fileId));
  }, []);

  const bulkDeleteFiles = useCallback((fileIds: string[]) => {
    if (!IS_MOCK_MODE) {
      for (const fileId of fileIds) {
        void filesService.remove(fileId).catch(() => {});
      }
    }
    const idSet = new Set(fileIds);
    setFiles((prev) => prev.filter((item) => !idSet.has(item.id)));
  }, []);

  const addTemplate = useCallback(
    (payload: UpsertTemplatePayload): FileRepositoryRecord => {
      const nextNum = 27 + files.length;
      const id = `tpl-${String(nextNum).padStart(3, "0")}`;
      const record: FileRepositoryRecord = {
        id,
        documentRef: `TPL-2026-${String(nextNum).padStart(3, "0")}`,
        fileName: payload.fileName || `${payload.templateName.trim()}.pdf`,
        extension: payload.fileName.toLowerCase().endsWith(".docx") ? "DOCX" : "PDF",
        fileSize: payload.fileSize || "480 KB",
        fileType: "Template",
        linkedType: "Unlinked",
        linkedLabel: "—",
        branch: payload.branch,
        uploadedOn: todayUkLabel(),
        uploadedBy: "Sarah Jenkins",
        accessRoles:
          payload.accessRoles.length > 0 ? payload.accessRoles : ["Admin", "Branch Manager"],
        notes: payload.description.trim() || undefined,
        kpiBucket: "template",
        templateCategory: payload.templateCategory,
        templateDescription: payload.description.trim(),
        templateStatus: payload.status,
      };
      setFiles((prev) => [record, ...prev]);
      return record;
    },
    [files.length]
  );

  const updateTemplate = useCallback(
    (templateId: string, payload: UpsertTemplatePayload) => {
      setFiles((prev) =>
        prev.map((item) =>
          item.id === templateId
            ? {
                ...item,
                fileName: payload.fileName || item.fileName,
                fileSize: payload.fileSize || item.fileSize,
                branch: payload.branch,
                accessRoles:
                  payload.accessRoles.length > 0
                    ? payload.accessRoles
                    : item.accessRoles,
                notes: payload.description.trim() || undefined,
                templateCategory: payload.templateCategory,
                templateDescription: payload.description.trim(),
                templateStatus: payload.status,
                uploadedOn: todayUkLabel(),
              }
            : item
        )
      );
    },
    []
  );

  const markNotificationRead = useCallback((notificationId: string) => {
    if (!IS_MOCK_MODE) {
      void notificationsService.markRead(notificationId).catch(() => {});
    }
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
    );
  }, []);

  const toggleNotificationRead = useCallback((notificationId: string) => {
    setNotifications((prev) => {
      const current = prev.find((n) => n.id === notificationId);
      if (!IS_MOCK_MODE && current && !current.read) {
        void notificationsService.markRead(notificationId).catch(() => {});
      }
      return prev.map((n) => (n.id === notificationId ? { ...n, read: !n.read } : n));
    });
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    if (!IS_MOCK_MODE) {
      void notificationsService.markAllRead().catch(() => {});
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  return (
    <FilesNotificationsContext.Provider
      value={{
        files,
        templates,
        notifications,
        unreadCount,
        dailyDigestEnabled,
        kpis,
        uploadFile,
        updateFileMetadata,
        replaceFileBinary,
        updateFilePermissions,
        deleteFile,
        bulkDeleteFiles,
        addTemplate,
        updateTemplate,
        markNotificationRead,
        toggleNotificationRead,
        markAllNotificationsRead,
        setDailyDigestEnabled,
      }}
    >
      {children}
    </FilesNotificationsContext.Provider>
  );
}

export function useFilesNotifications() {
  const ctx = useContext(FilesNotificationsContext);
  if (!ctx) {
    throw new Error(
      "useFilesNotifications must be used inside FilesNotificationsProvider"
    );
  }
  return ctx;
}
