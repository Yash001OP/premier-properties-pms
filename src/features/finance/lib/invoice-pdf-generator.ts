import {
  formatInvoiceDateUk,
  formatInvoiceGbp,
  getInvoiceBranchBrand,
  type CreatedInvoiceRecord,
  type InvoiceBranchBrand,
} from "@/features/finance/lib/invoice-branding";

/**
 * Pure TypeScript PDF 1.4 generator for branch-branded Premier Properties PMS invoices.
 *
 * Produces a valid, standards-compliant binary PDF with:
 * - Distinct layout, colour palette, and vector logo emblem per branch:
 *     1. Premier Properties Stratford (`stratford-executive`)
 *     2. Premier Properties Woodford  (`woodford-editorial`)
 *     3. Aymont Property              (`aymont-modern`)
 * - Proper WinAnsiEncoding for £ (\243), em-dash (\227), middle dot (\267)
 * - Exact byte-offset xref table so every PDF viewer opens it cleanly.
 */

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 44;

type Rgb = [number, number, number];

function rgbStr(c: Rgb): string {
  return `${c[0].toFixed(3)} ${c[1].toFixed(3)} ${c[2].toFixed(3)}`;
}

/**
 * Encodes a string into a PDF literal string using WinAnsiEncoding escapes
 * for common UK currency/punctuation symbols.
 */
function pdfText(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const code = raw.charCodeAt(i);
    if (ch === "\\") {
      out += "\\\\";
    } else if (ch === "(") {
      out += "\\(";
    } else if (ch === ")") {
      out += "\\)";
    } else if (code === 0x00a3) {
      // £ in WinAnsiEncoding
      out += "\\243";
    } else if (code === 0x2013) {
      // en-dash
      out += "\\226";
    } else if (code === 0x2014) {
      // em-dash
      out += "\\227";
    } else if (code === 0x00b7) {
      // middle dot ·
      out += "\\267";
    } else if (code === 0x2018 || code === 0x2019) {
      out += "'";
    } else if (code === 0x201c || code === 0x201d) {
      out += '"';
    } else if (code >= 32 && code <= 126) {
      out += ch;
    } else {
      out += " ";
    }
  }
  return `(${out})`;
}

/**
 * Rough average character width factor for Helvetica / Helvetica-Bold
 * so we can right-align currency and wrap multiline descriptions cleanly.
 */
function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  const factor = bold ? 0.56 : 0.52;
  return text.length * fontSize * factor;
}

function wrapText(text: string, maxWidthPt: number, fontSize: number, bold = false): string[] {
  const paragraphs = text.replace(/\r\n/g, "\n").split("\n");
  const lines: string[] = [];
  const approxChars = Math.max(12, Math.floor(maxWidthPt / (fontSize * (bold ? 0.56 : 0.52))));

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = "";
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= approxChars) {
        current = `${current} ${word}`;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [""];
}

class PdfCanvas {
  private ops: string[] = [];

  rect(x: number, yBottom: number, w: number, h: number, fill?: Rgb, stroke?: Rgb, lineWidth = 1) {
    this.ops.push("q");
    if (fill) this.ops.push(`${rgbStr(fill)} rg`);
    if (stroke) {
      this.ops.push(`${rgbStr(stroke)} RG`);
      this.ops.push(`${lineWidth.toFixed(2)} w`);
    }
    this.ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
    if (fill && stroke) this.ops.push("B");
    else if (fill) this.ops.push("f");
    else if (stroke) this.ops.push("S");
    this.ops.push("Q");
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: Rgb, lineWidth = 1) {
    this.ops.push("q");
    this.ops.push(`${rgbStr(stroke)} RG`);
    this.ops.push(`${lineWidth.toFixed(2)} w`);
    this.ops.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
    this.ops.push("Q");
  }

  text(
    str: string,
    x: number,
    yBaseline: number,
    size: number,
    color: Rgb,
    bold = false,
    align: "left" | "right" = "left"
  ) {
    const fontKey = bold ? "/F2" : "/F1";
    const drawX = align === "right" ? x - estimateTextWidth(str, size, bold) : x;
    this.ops.push("BT");
    this.ops.push(`${fontKey} ${size.toFixed(1)} Tf`);
    this.ops.push(`${rgbStr(color)} rg`);
    this.ops.push(`1 0 0 1 ${drawX.toFixed(2)} ${yBaseline.toFixed(2)} Tm`);
    this.ops.push(`${pdfText(str)} Tj`);
    this.ops.push("ET");
  }

  /**
   * Draws the Premier Properties house-shaped P monogram (Stratford & Woodford).
   */
  drawPremierMonogram(x: number, yBottom: number, size: number, strokeColor: Rgb) {
    const s = size;
    this.ops.push("q");
    this.ops.push(`${rgbStr(strokeColor)} RG`);
    this.ops.push(`${(s * 0.085).toFixed(2)} w`);
    this.ops.push("1 J 1 j");
    // Gable roof
    this.ops.push(
      `${(x + s * 0.08).toFixed(2)} ${(yBottom + s * 0.62).toFixed(2)} m ` +
        `${(x + s * 0.5).toFixed(2)} ${(yBottom + s * 0.96).toFixed(2)} l ` +
        `${(x + s * 0.92).toFixed(2)} ${(yBottom + s * 0.62).toFixed(2)} l S`
    );
    // P vertical stem + upper box
    this.ops.push(
      `${(x + s * 0.24).toFixed(2)} ${(yBottom + s * 0.08).toFixed(2)} m ` +
        `${(x + s * 0.24).toFixed(2)} ${(yBottom + s * 0.66).toFixed(2)} l ` +
        `${(x + s * 0.76).toFixed(2)} ${(yBottom + s * 0.66).toFixed(2)} l ` +
        `${(x + s * 0.76).toFixed(2)} ${(yBottom + s * 0.34).toFixed(2)} l ` +
        `${(x + s * 0.38).toFixed(2)} ${(yBottom + s * 0.34).toFixed(2)} l S`
    );
    this.ops.push("Q");
  }

  /**
   * Draws a distinct architectural peak "A" emblem for Aymont Property.
   */
  drawAymontEmblem(x: number, yBottom: number, size: number, strokeColor: Rgb, accentColor: Rgb) {
    const s = size;
    this.ops.push("q");
    // Outer architectural diamond/frame accent
    this.ops.push(`${rgbStr(accentColor)} RG`);
    this.ops.push(`${(s * 0.06).toFixed(2)} w`);
    this.ops.push(
      `${x.toFixed(2)} ${(yBottom + s * 0.06).toFixed(2)} ${s.toFixed(2)} ${(s * 0.88).toFixed(2)} re S`
    );
    // Bold geometric "A" peak
    this.ops.push(`${rgbStr(strokeColor)} RG`);
    this.ops.push(`${(s * 0.095).toFixed(2)} w`);
    this.ops.push("1 J 1 j");
    this.ops.push(
      `${(x + s * 0.2).toFixed(2)} ${(yBottom + s * 0.18).toFixed(2)} m ` +
        `${(x + s * 0.5).toFixed(2)} ${(yBottom + s * 0.82).toFixed(2)} l ` +
        `${(x + s * 0.8).toFixed(2)} ${(yBottom + s * 0.18).toFixed(2)} l S`
    );
    // Crossbar
    this.ops.push(`${rgbStr(accentColor)} RG`);
    this.ops.push(
      `${(x + s * 0.32).toFixed(2)} ${(yBottom + s * 0.38).toFixed(2)} m ` +
        `${(x + s * 0.68).toFixed(2)} ${(yBottom + s * 0.38).toFixed(2)} l S`
    );
    this.ops.push("Q");
  }

  buildStream(): string {
    return this.ops.join("\n");
  }
}

const WHITE: Rgb = [1, 1, 1];
const DARK_TEXT: Rgb = [0.11, 0.14, 0.18];
const MUTED_TEXT: Rgb = [0.4, 0.44, 0.5];
const BORDER_LIGHT: Rgb = [0.87, 0.85, 0.81];
const ROW_ALT: Rgb = [0.985, 0.98, 0.968];

function drawBranchHeader(
  canvas: PdfCanvas,
  brand: InvoiceBranchBrand,
  invoice: CreatedInvoiceRecord
): number {
  if (brand.layout === "stratford-executive") {
    // Full-width Navy Executive Header + Gold accent bar
    const headerH = 112;
    const headerBottom = PAGE_H - headerH;
    canvas.rect(0, headerBottom, PAGE_W, headerH, brand.primaryRgb);
    canvas.rect(0, headerBottom - 4, PAGE_W, 4, brand.accentRgb);

    // House-P white monogram on left
    canvas.drawPremierMonogram(MARGIN_X, headerBottom + 36, 40, WHITE);

    // Company block next to logo
    canvas.text(brand.displayName.toUpperCase(), MARGIN_X + 52, headerBottom + 62, 15, WHITE, true);
    canvas.text(brand.companyLegalName, MARGIN_X + 52, headerBottom + 46, 9, brand.accentRgb, true);
    canvas.text(
      `${brand.officeAddressLine1}, ${brand.officeAddressLine2}`,
      MARGIN_X + 52,
      headerBottom + 32,
      8.5,
      [0.85, 0.88, 0.92]
    );
    canvas.text(
      `${brand.phone}  ·  ${brand.email}`,
      MARGIN_X + 52,
      headerBottom + 19,
      8.5,
      [0.85, 0.88, 0.92]
    );

    // Right side INVOICE badge
    canvas.text("INVOICE", PAGE_W - MARGIN_X, headerBottom + 62, 22, WHITE, true, "right");
    canvas.text(
      `Ref: ${invoice.reference}`,
      PAGE_W - MARGIN_X,
      headerBottom + 42,
      10,
      brand.accentRgb,
      true,
      "right"
    );
    canvas.text(
      brand.companyRegNo,
      PAGE_W - MARGIN_X,
      headerBottom + 24,
      8,
      [0.78, 0.82, 0.88],
      false,
      "right"
    );
    return headerBottom - 26;
  }

  if (brand.layout === "woodford-editorial") {
    // Editorial split header with vertical bronze-gold accent bar on left
    canvas.rect(0, PAGE_H - 8, PAGE_W, 8, brand.primaryRgb);
    canvas.rect(MARGIN_X, PAGE_H - 114, 5, 86, brand.accentRgb);

    // Monogram crest on ivory square
    canvas.rect(MARGIN_X + 14, PAGE_H - 76, 42, 42, brand.tintRgb, BORDER_LIGHT, 0.75);
    canvas.drawPremierMonogram(MARGIN_X + 20, PAGE_H - 71, 30, brand.primaryRgb);

    // Left title
    canvas.text(brand.displayName, MARGIN_X + 66, PAGE_H - 48, 15, brand.primaryRgb, true);
    canvas.text(brand.tagline, MARGIN_X + 66, PAGE_H - 63, 8.5, brand.accentRgb, true);
    canvas.text(brand.companyLegalName, MARGIN_X + 14, PAGE_H - 92, 8.5, MUTED_TEXT);
    canvas.text(
      `${brand.officeAddressLine1}, ${brand.officeAddressLine2}`,
      MARGIN_X + 14,
      PAGE_H - 104,
      8.5,
      MUTED_TEXT
    );

    // Right invoice header block
    canvas.rect(PAGE_W - MARGIN_X - 168, PAGE_H - 108, 168, 78, brand.tintRgb, BORDER_LIGHT, 0.75);
    canvas.text("TAX / RENT INVOICE", PAGE_W - MARGIN_X - 12, PAGE_H - 50, 12, brand.primaryRgb, true, "right");
    canvas.text(invoice.reference, PAGE_W - MARGIN_X - 12, PAGE_H - 68, 11, brand.accentRgb, true, "right");
    canvas.text(brand.phone, PAGE_W - MARGIN_X - 12, PAGE_H - 84, 8, MUTED_TEXT, false, "right");
    canvas.text(brand.email, PAGE_W - MARGIN_X - 12, PAGE_H - 96, 8, MUTED_TEXT, false, "right");

    canvas.line(MARGIN_X, PAGE_H - 126, PAGE_W - MARGIN_X, PAGE_H - 126, BORDER_LIGHT, 1);
    return PAGE_H - 144;
  }

  // Aymont Property (`aymont-modern`): Deep Emerald asymmetric header + Sand Gold stripe
  const headerH = 116;
  const headerBottom = PAGE_H - headerH;
  canvas.rect(0, headerBottom, PAGE_W, headerH, brand.primaryRgb);
  canvas.rect(0, headerBottom, 12, headerH, brand.accentRgb);
  canvas.rect(0, headerBottom - 3, PAGE_W, 3, brand.accentRgb);

  canvas.drawAymontEmblem(MARGIN_X, headerBottom + 36, 42, WHITE, brand.accentRgb);

  canvas.text("AYMONT PROPERTY", MARGIN_X + 56, headerBottom + 66, 16, WHITE, true);
  canvas.text(brand.tagline, MARGIN_X + 56, headerBottom + 50, 8.5, brand.accentRgb, true);
  canvas.text(
    `${brand.officeAddressLine1} · ${brand.officeAddressLine2}`,
    MARGIN_X + 56,
    headerBottom + 34,
    8.5,
    [0.84, 0.91, 0.9]
  );
  canvas.text(
    `${brand.phone}  ·  ${brand.email}  ·  ${brand.website}`,
    MARGIN_X + 56,
    headerBottom + 20,
    8,
    [0.84, 0.91, 0.9]
  );

  // Right rounded-look pill box
  canvas.rect(PAGE_W - MARGIN_X - 142, headerBottom + 30, 142, 56, [0.09, 0.3, 0.31], brand.accentRgb, 1);
  canvas.text("INVOICE", PAGE_W - MARGIN_X - 12, headerBottom + 64, 15, WHITE, true, "right");
  canvas.text(invoice.reference, PAGE_W - MARGIN_X - 12, headerBottom + 44, 9.5, brand.accentRgb, true, "right");

  return headerBottom - 26;
}

export function generateBrandedInvoicePdfBytes(invoice: CreatedInvoiceRecord): Uint8Array {
  const brand = getInvoiceBranchBrand(invoice.branchId, invoice.branchDisplayName);
  const canvas = new PdfCanvas();

  let y = drawBranchHeader(canvas, brand, invoice);

  // ── Metadata + Billing Section (Two-column layout) ────────────────────────
  const contentW = PAGE_W - MARGIN_X * 2;
  const colGap = 18;
  const leftW = contentW * 0.54;
  const rightW = contentW - leftW - colGap;
  const rightX = MARGIN_X + leftW + colGap;

  const recipientLines = wrapText(invoice.recipientAddress, leftW - 24, 9);
  const propertyLines = wrapText(
    `${invoice.propertyCode ? `${invoice.propertyCode} — ` : ""}${invoice.propertyAddress}`,
    rightW - 24,
    9
  );
  const infoBoxH = Math.max(106, 54 + Math.max(recipientLines.length, propertyLines.length + 2) * 13);
  const infoBoxBottom = y - infoBoxH;

  // Left box: Invoice To
  canvas.rect(MARGIN_X, infoBoxBottom, leftW, infoBoxH, brand.tintRgb, BORDER_LIGHT, 0.75);
  canvas.text("INVOICE TO", MARGIN_X + 12, y - 18, 8, brand.accentRgb, true);
  canvas.text(invoice.recipientName, MARGIN_X + 12, y - 34, 11, DARK_TEXT, true);
  let ry = y - 50;
  for (const line of recipientLines.slice(0, 5)) {
    canvas.text(line, MARGIN_X + 12, ry, 9, MUTED_TEXT);
    ry -= 13;
  }

  // Right box: Invoice Details & Property
  canvas.rect(rightX, infoBoxBottom, rightW, infoBoxH, WHITE, BORDER_LIGHT, 0.75);
  canvas.text("INVOICE DETAILS", rightX + 12, y - 18, 8, brand.accentRgb, true);

  const metaRows: [string, string][] = [
    ["Invoice Date:", formatInvoiceDateUk(invoice.invoiceDate)],
    ["Due Date:", formatInvoiceDateUk(invoice.dueDate)],
    ["Reference:", invoice.reference],
    ["Branch:", brand.displayName],
  ];
  let my = y - 34;
  for (const [k, v] of metaRows) {
    canvas.text(k, rightX + 12, my, 8.5, MUTED_TEXT, true);
    canvas.text(v, rightX + rightW - 12, my, 8.5, DARK_TEXT, k === "Due Date:", "right");
    my -= 14;
  }

  y = infoBoxBottom - 16;

  // Property Strip
  const propStripH = 28 + Math.max(0, propertyLines.length - 1) * 12;
  const propStripBottom = y - propStripH;
  canvas.rect(MARGIN_X, propStripBottom, contentW, propStripH, ROW_ALT, BORDER_LIGHT, 0.75);
  canvas.rect(MARGIN_X, propStripBottom, 4, propStripH, brand.accentRgb);
  canvas.text("PROPERTY ADDRESS:", MARGIN_X + 12, y - 17, 8, brand.primaryRgb, true);
  let py = y - 17;
  for (let i = 0; i < propertyLines.slice(0, 2).length; i += 1) {
    canvas.text(propertyLines[i], MARGIN_X + 118, py, 9, DARK_TEXT, i === 0);
    py -= 12;
  }

  y = propStripBottom - 22;

  // ── Line Items Table ──────────────────────────────────────────────────────
  const tableHeaderH = 26;
  const colDescW = contentW * 0.52;
  const colQtyX = MARGIN_X + colDescW + 52;
  const colUnitX = MARGIN_X + colDescW + 144;
  const colTotalX = MARGIN_X + contentW - 12;

  canvas.rect(MARGIN_X, y - tableHeaderH, contentW, tableHeaderH, brand.primaryRgb);
  canvas.text("DESCRIPTION", MARGIN_X + 12, y - 16, 8.5, WHITE, true);
  canvas.text("QTY", colQtyX, y - 16, 8.5, WHITE, true, "right");
  canvas.text("UNIT PRICE", colUnitX, y - 16, 8.5, WHITE, true, "right");
  canvas.text("TOTAL (GBP)", colTotalX, y - 16, 8.5, WHITE, true, "right");

  y -= tableHeaderH;

  const descLines = wrapText(invoice.description, colDescW - 20, 9.5);
  const rowH = Math.max(46, 20 + descLines.length * 14);
  const rowBottom = y - rowH;
  canvas.rect(MARGIN_X, rowBottom, contentW, rowH, WHITE, BORDER_LIGHT, 0.75);

  let dy = y - 18;
  for (const line of descLines.slice(0, 12)) {
    canvas.text(line, MARGIN_X + 12, dy, 9.5, DARK_TEXT);
    dy -= 14;
  }
  canvas.text(String(invoice.quantity), colQtyX, y - 18, 9.5, DARK_TEXT, false, "right");
  canvas.text(formatInvoiceGbp(invoice.unitPrice), colUnitX, y - 18, 9.5, DARK_TEXT, false, "right");
  canvas.text(formatInvoiceGbp(invoice.totalPrice), colTotalX, y - 18, 9.5, DARK_TEXT, true, "right");

  y = rowBottom - 16;

  // ── Totals Box (Right aligned) ────────────────────────────────────────────
  const totalsW = 224;
  const totalsX = PAGE_W - MARGIN_X - totalsW;
  const totalsH = 62;
  const totalsBottom = y - totalsH;

  canvas.rect(totalsX, totalsBottom, totalsW, totalsH, brand.tintRgb, BORDER_LIGHT, 0.75);
  canvas.text("Subtotal (GBP)", totalsX + 12, y - 18, 9, MUTED_TEXT);
  canvas.text(formatInvoiceGbp(invoice.totalPrice), totalsX + totalsW - 12, y - 18, 9, DARK_TEXT, false, "right");
  canvas.line(totalsX + 10, y - 28, totalsX + totalsW - 10, y - 28, BORDER_LIGHT, 0.75);

  canvas.rect(totalsX, totalsBottom, totalsW, 30, brand.primaryRgb);
  canvas.text("TOTAL DUE (GBP)", totalsX + 12, totalsBottom + 11, 9.5, WHITE, true);
  canvas.text(
    formatInvoiceGbp(invoice.totalPrice),
    totalsX + totalsW - 12,
    totalsBottom + 11,
    11.5,
    brand.accentRgb,
    true,
    "right"
  );

  y = totalsBottom - 26;

  // ── Bank Details Payment Instructions Box ─────────────────────────────────
  const bankH = invoice.bankDetails.paymentNote ? 116 : 100;
  const bankBottom = Math.max(76, y - bankH);
  canvas.rect(MARGIN_X, bankBottom, contentW, bankH, brand.tintRgb, BORDER_LIGHT, 0.75);
  canvas.rect(MARGIN_X, bankBottom + bankH - 24, contentW, 24, [0.94, 0.93, 0.9]);
  canvas.text("BANK DETAILS FOR PAYMENT (BACS / FASTER PAYMENTS)", MARGIN_X + 12, bankBottom + bankH - 15, 8.5, brand.primaryRgb, true);

  const bankTopY = bankBottom + bankH - 40;
  const bankCol2X = MARGIN_X + contentW * 0.52;

  canvas.text("Account Name:", MARGIN_X + 12, bankTopY, 8.5, MUTED_TEXT, true);
  canvas.text(invoice.bankDetails.accountName, MARGIN_X + 94, bankTopY, 9, DARK_TEXT, true);

  canvas.text("Bank Name:", MARGIN_X + 12, bankTopY - 16, 8.5, MUTED_TEXT, true);
  canvas.text(invoice.bankDetails.bankName, MARGIN_X + 94, bankTopY - 16, 9, DARK_TEXT);

  canvas.text("Sort Code:", bankCol2X, bankTopY, 8.5, MUTED_TEXT, true);
  canvas.text(invoice.bankDetails.sortCode, bankCol2X + 86, bankTopY, 9, DARK_TEXT, true);

  canvas.text("Account Number:", bankCol2X, bankTopY - 16, 8.5, MUTED_TEXT, true);
  canvas.text(invoice.bankDetails.accountNumber, bankCol2X + 86, bankTopY - 16, 9, DARK_TEXT, true);

  canvas.text("Payment Reference:", MARGIN_X + 12, bankTopY - 34, 8.5, MUTED_TEXT, true);
  canvas.text(invoice.reference, MARGIN_X + 108, bankTopY - 34, 9, brand.primaryRgb, true);

  if (invoice.bankDetails.paymentNote) {
    canvas.text("Note:", MARGIN_X + 12, bankTopY - 50, 8.5, MUTED_TEXT, true);
    canvas.text(invoice.bankDetails.paymentNote.slice(0, 90), MARGIN_X + 46, bankTopY - 50, 8.5, MUTED_TEXT);
  }

  // ── Footer ────────────────────────────────────────────────────────────────
  canvas.line(MARGIN_X, 54, PAGE_W - MARGIN_X, 54, BORDER_LIGHT, 0.75);
  canvas.text(brand.footerNote, MARGIN_X, 38, 7.5, MUTED_TEXT);
  canvas.text(
    `${brand.companyLegalName}  ·  ${brand.companyRegNo}`,
    MARGIN_X,
    26,
    7.5,
    MUTED_TEXT
  );
  canvas.text("Page 1 of 1", PAGE_W - MARGIN_X, 26, 7.5, MUTED_TEXT, false, "right");

  // ── Assemble PDF 1.4 binary with exact xref offsets ───────────────────────
  const streamContent = canvas.buildStream();
  const encoder = new TextEncoder();
  const streamByteLen = encoder.encode(streamContent).length;

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  const header = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const parts: Uint8Array[] = [encoder.encode(header)];
  let offset = parts[0].length;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(offset);
    const bytes = encoder.encode(obj);
    parts.push(bytes);
    offset += bytes.length;
  }

  const xrefStart = offset;
  let xref = `xref\n0 ${objects.length + 1}\n`;
  xref += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  const trailer =
    `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  parts.push(encoder.encode(trailer));

  const totalLen = parts.reduce((sum, p) => sum + p.length, 0);
  const result = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of parts) {
    result.set(p, cursor);
    cursor += p.length;
  }
  return result;
}

export function downloadBrandedInvoicePdf(invoice: CreatedInvoiceRecord): string {
  const bytes = generateBrandedInvoicePdfBytes(invoice);
  const safeRef = invoice.reference.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const brandSlug = invoice.branchDisplayName.replace(/[^a-zA-Z0-9]+/g, "_");
  const filename = `${safeRef}_${brandSlug}.pdf`;

  const arrayBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const blob = new Blob([arrayBuffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
