import { signInLive } from "./lib/live-auth.mjs";
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const API = `${BASE}/api/v1`;

async function jsonRequest(path, { method = "GET", body, cookie } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { res, json };
}

function getSetCookie(res) {
  if (typeof res.headers.getSetCookie === "function") {
    return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  }
  const single = res.headers.get("set-cookie");
  return single ? single.split(",")[0].split(";")[0] : "";
}

async function signIn(email, password) {
  return signInLive({ apiBase: API, email, password, request: typeof jsonRequest === "function" ? jsonRequest : request });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const cookie = await signIn(
    "eleanor.vance@premierproperties.co.uk",
    "PremierProps2026!"
  );

  const branches = await jsonRequest("/branches", { cookie });
  const branchId = branches.json.data?.[0]?.id;
  assert(branchId, "No branch available");

  const properties = await jsonRequest("/properties", { cookie });
  const property = properties.json.data?.[0];
  assert(property?.id, "No property available");

  const pdf = Buffer.from(
    "%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\ntrailer<< /Root 1 0 R >>\n%%EOF\n"
  );
  const form = new FormData();
  form.append("file", new Blob([pdf], { type: "application/pdf" }), "verify-doc.pdf");
  form.append("name", "Verify document");
  form.append("category", "Contract");
  form.append("entityType", "Property");
  form.append("propertyId", property.id);
  form.append("branchId", branchId);
  form.append("entityReference", property.code ?? property.title);

  const uploadRes = await fetch(`${API}/files`, {
    method: "POST",
    headers: { cookie },
    body: form,
  });
  const uploadJson = await uploadRes.json().catch(() => ({}));
  assert(uploadRes.status === 201, `Upload failed: ${uploadRes.status} ${JSON.stringify(uploadJson)}`);
  const docId = uploadJson.data?.id;
  assert(docId, "Upload returned no document id");

  const listed = await jsonRequest("/files", { cookie });
  assert(listed.res.ok, `List files failed: ${listed.res.status}`);
  assert(
    (listed.json.data ?? []).some((row) => row.id === docId),
    "Uploaded document missing from list"
  );

  const opened = await jsonRequest(`/documents/${docId}/open`, { cookie });
  assert(opened.res.ok, `Open failed: ${opened.res.status}`);
  assert(opened.json.data?.accessUrl, "Open returned no accessUrl");

  const download = await fetch(`${API}/files/${docId}/download`, {
    headers: { cookie },
  });
  assert(download.ok, `Download failed: ${download.status}`);
  const downloadType = download.headers.get("content-type") ?? "";
  assert(downloadType.includes("pdf"), `Download content type was ${downloadType}`);

  const listedAfter = (listed.json.data ?? []).find((row) => row.id === docId);
  assert(
    listedAfter?.webViewUrl === `/api/v1/files/${docId}/download`,
    `List returned non-id download URL: ${listedAfter?.webViewUrl}`
  );
  assert(
    opened.json.data.accessUrl === `/api/v1/files/${docId}/download`,
    `Open returned unexpected accessUrl: ${opened.json.data.accessUrl}`
  );

  const linked = await jsonRequest(`/documents/drive-file-verify/link`, {
    method: "POST",
    cookie,
    body: {
      name: "Linked verify file",
      category: "Lease Agreement",
      entityType: "Property",
      propertyId: property.id,
      branchId,
      entityReference: "LINK-VERIFY",
    },
  });
  assert(linked.res.status === 201, `Link failed: ${linked.res.status} ${JSON.stringify(linked.json)}`);

  console.log("verify-documents-wiring: PASS", docId);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
