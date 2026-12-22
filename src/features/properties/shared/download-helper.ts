export function triggerTextFileDownload(
  filename: string,
  content: string,
  mimeType = "text/plain;charset=utf-8"
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function triggerUrlFileDownload(
  url: string,
  filename: string
): Promise<void> {
  const clickDownload = (href: string, revoke?: boolean) => {
    const link = document.createElement("a");
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (revoke) URL.revokeObjectURL(href);
  };

  if (url.startsWith("blob:") || url.startsWith("data:")) {
    clickDownload(url);
    return;
  }

  try {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) {
      throw new Error(`Download failed (${res.status})`);
    }
    const blob = await res.blob();
    clickDownload(URL.createObjectURL(blob), true);
  } catch (error) {
    const absolute = new URL(url, window.location.origin);
    if (absolute.origin !== window.location.origin) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    throw error;
  }
}

export function triggerMockPdfDownload(filename: string, title: string, lines: string[]): void {
  const bodyText = [
    "PREMIER PROPERTIES PMS — MOCK DOCUMENT PREVIEW",
    "==============================================",
    `Document: ${title}`,
    `Generated: ${new Date().toLocaleString("en-GB")}`,
    "",
    ...lines,
    "",
    "(Frontend mock download demonstration — backend PDF service pending)",
  ].join("\n");
  triggerTextFileDownload(filename, bodyText, "application/pdf");
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const escapeCell = (value: string | number) => {
    const str = String(value);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvContent = [
    headers.map(escapeCell).join(","),
    ...rows.map((row) => row.map(escapeCell).join(",")),
  ].join("\n");

  triggerTextFileDownload(filename, csvContent, "text/csv;charset=utf-8;");
}
