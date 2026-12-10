import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/**
 * Generic A4 report renderer (pdf-lib, standard fonts): branded header, KPI
 * tiles, and tables that paginate with repeated headers, zebra rows and
 * right-aligned figures, plus "Page x of y" footers.
 */

export type ReportKpi = { label: string; value: string; hint?: string };

export type ReportColumn = {
  header: string;
  /** Relative width; columns share the content width in proportion. */
  width: number;
  align?: "left" | "right" | "center";
};

export type ReportBlock =
  | { type: "kpis"; items: ReportKpi[] }
  | { type: "heading"; text: string; note?: string }
  | { type: "note"; text: string }
  | {
      type: "table";
      columns: ReportColumn[];
      rows: string[][];
      /** Bold totals row with a rule above it. */
      footer?: string[];
      emptyText?: string;
    };

export type ReportDocument = {
  title: string;
  subtitle?: string;
  rangeLabel: string;
  generatedAt: Date;
  sellerName: string;
  blocks: ReportBlock[];
};

const BRAND = rgb(0.71, 0.04, 0.125); // #B50A20
const INK = rgb(0.12, 0.11, 0.1);
const MUTED = rgb(0.43, 0.4, 0.39);
const LINE = rgb(0.88, 0.85, 0.83);
const SHADE = rgb(0.98, 0.95, 0.93);
const ZEBRA = rgb(0.992, 0.98, 0.972);
const WHITE = rgb(1, 1, 1);

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 36;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER_H = 30;
const ROW_H = 17;
const HEADER_ROW_H = 20;
const CELL_PAD = 5;

/** Standard PDF fonts only cover WinAnsi: replace anything else so drawing never throws. */
export function pdfSafe(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/₹/g, "Rs.")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

/** Rs. 12,34,567.89 (Indian grouping). */
export function formatReportRs(paise: number, decimals = 2): string {
  const negative = paise < 0;
  const fixed = (Math.abs(paise) / 100).toFixed(decimals);
  const [whole, frac] = fixed.split(".");
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last3}` : last3;
  return `${negative ? "-" : ""}Rs. ${grouped}${frac ? `.${frac}` : ""}`;
}

export function formatReportNumber(n: number): string {
  const whole = String(Math.round(Math.abs(n)));
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last3}` : last3;
  return `${n < 0 ? "-" : ""}${grouped}`;
}

function fit(text: string, font: PDFFont, size: number, maxWidth: number) {
  const t = pdfSafe(text);
  if (font.widthOfTextAtSize(t, size) <= maxWidth) return t;
  let lo = 0;
  let hi = t.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (font.widthOfTextAtSize(`${t.slice(0, mid)}...`, size) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${t.slice(0, lo).trimEnd()}...`;
}

type Ctx = {
  pdf: PDFDocument;
  page: PDFPage;
  y: number;
  regular: PDFFont;
  bold: PDFFont;
  doc: ReportDocument;
  logo: Awaited<ReturnType<PDFDocument["embedPng"]>> | null;
};

function drawText(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  font: PDFFont,
  size: number,
  color = INK,
  align: "left" | "right" | "center" = "left",
  width = 0,
) {
  const t = pdfSafe(text);
  const w = font.widthOfTextAtSize(t, size);
  const dx = align === "right" ? width - w : align === "center" ? (width - w) / 2 : 0;
  page.drawText(t, { x: x + dx, y, size, font, color });
}

function drawFirstPageHeader(ctx: Ctx) {
  const { page, doc, bold, regular, logo } = ctx;
  const top = PAGE_H - MARGIN;
  let leftBottom = top;
  if (logo) {
    const w = 110;
    const h = (logo.height / logo.width) * w;
    page.drawImage(logo, { x: MARGIN, y: top - h, width: w, height: h });
    leftBottom = top - h;
  } else {
    drawText(page, doc.sellerName, MARGIN, top - 16, bold, 16, BRAND);
    leftBottom = top - 20;
  }

  const rightW = CONTENT_W - 130;
  const rightX = PAGE_W - MARGIN - rightW;
  drawText(page, doc.title, rightX, top - 20, bold, 18, BRAND, "right", rightW);
  let ry = top - 36;
  if (doc.subtitle) {
    drawText(page, fit(doc.subtitle, regular, 10, rightW), rightX, ry, bold, 10, INK, "right", rightW);
    ry -= 14;
  }
  drawText(page, `Period: ${doc.rangeLabel}`, rightX, ry, regular, 9.5, INK, "right", rightW);
  ry -= 13;
  const generated = doc.generatedAt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
  drawText(page, `Generated: ${generated} IST`, rightX, ry, regular, 8.5, MUTED, "right", rightW);

  const bottom = Math.min(leftBottom, ry) - 12;
  page.drawRectangle({ x: MARGIN, y: bottom, width: CONTENT_W, height: 2, color: BRAND });
  ctx.y = bottom - 16;
}

function drawContinuationHeader(ctx: Ctx) {
  const { page, doc, bold, regular } = ctx;
  const top = PAGE_H - MARGIN;
  drawText(page, doc.sellerName, MARGIN, top - 10, bold, 10, BRAND);
  drawText(
    page,
    `${doc.title}${doc.subtitle ? ` - ${doc.subtitle}` : ""} | ${doc.rangeLabel}`,
    MARGIN + 140,
    top - 10,
    regular,
    8.5,
    MUTED,
    "right",
    CONTENT_W - 140,
  );
  page.drawLine({
    start: { x: MARGIN, y: top - 18 },
    end: { x: PAGE_W - MARGIN, y: top - 18 },
    thickness: 0.75,
    color: LINE,
  });
  ctx.y = top - 34;
}

function newPage(ctx: Ctx) {
  ctx.page = ctx.pdf.addPage([PAGE_W, PAGE_H]);
  drawContinuationHeader(ctx);
}

function ensureSpace(ctx: Ctx, needed: number) {
  if (ctx.y - needed < MARGIN + FOOTER_H) {
    newPage(ctx);
    return true;
  }
  return false;
}

function drawKpis(ctx: Ctx, items: ReportKpi[]) {
  const perRow = 4;
  const gap = 8;
  const boxW = (CONTENT_W - gap * (perRow - 1)) / perRow;
  const boxH = 50;
  for (let i = 0; i < items.length; i += perRow) {
    ensureSpace(ctx, boxH + gap);
    const row = items.slice(i, i + perRow);
    row.forEach((kpi, j) => {
      const x = MARGIN + j * (boxW + gap);
      const y = ctx.y - boxH;
      ctx.page.drawRectangle({
        x,
        y,
        width: boxW,
        height: boxH,
        color: SHADE,
        borderColor: LINE,
        borderWidth: 0.75,
      });
      ctx.page.drawRectangle({ x, y: y + boxH - 3, width: boxW, height: 3, color: BRAND });
      drawText(ctx.page, fit(kpi.label.toUpperCase(), ctx.bold, 7, boxW - 16), x + 8, y + boxH - 15, ctx.bold, 7, MUTED);
      drawText(ctx.page, fit(kpi.value, ctx.bold, 13, boxW - 16), x + 8, y + boxH - 32, ctx.bold, 13, INK);
      if (kpi.hint) {
        drawText(ctx.page, fit(kpi.hint, ctx.regular, 7, boxW - 16), x + 8, y + 7, ctx.regular, 7, MUTED);
      }
    });
    ctx.y -= boxH + gap;
  }
  ctx.y -= 8;
}

function drawHeading(ctx: Ctx, text: string, note?: string) {
  ensureSpace(ctx, 24 + HEADER_ROW_H + ROW_H * 2);
  drawText(ctx.page, text, MARGIN, ctx.y - 12, ctx.bold, 12, INK);
  if (note) {
    drawText(ctx.page, note, MARGIN, ctx.y - 25, ctx.regular, 8.5, MUTED);
    ctx.y -= 33;
  } else {
    ctx.y -= 20;
  }
}

function drawNote(ctx: Ctx, text: string) {
  const words = pdfSafe(text).split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.regular.widthOfTextAtSize(next, 8.5) > CONTENT_W) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  for (const l of lines) {
    ensureSpace(ctx, 12);
    drawText(ctx.page, l, MARGIN, ctx.y - 10, ctx.regular, 8.5, MUTED);
    ctx.y -= 12;
  }
  ctx.y -= 6;
}

function drawTable(ctx: Ctx, block: Extract<ReportBlock, { type: "table" }>) {
  const total = block.columns.reduce((s, c) => s + c.width, 0);
  const widths = block.columns.map((c) => (c.width / total) * CONTENT_W);
  const xs = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((s, w) => s + w, 0));

  const header = () => {
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - HEADER_ROW_H, width: CONTENT_W, height: HEADER_ROW_H, color: BRAND });
    block.columns.forEach((c, i) => {
      drawText(
        ctx.page,
        fit(c.header, ctx.bold, 8, widths[i] - CELL_PAD * 2),
        xs[i] + CELL_PAD,
        ctx.y - 13.5,
        ctx.bold,
        8,
        WHITE,
        c.align ?? "left",
        widths[i] - CELL_PAD * 2,
      );
    });
    ctx.y -= HEADER_ROW_H;
  };

  ensureSpace(ctx, HEADER_ROW_H + ROW_H * 2);
  header();

  if (block.rows.length === 0) {
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - ROW_H * 1.6, width: CONTENT_W, height: ROW_H * 1.6, color: ZEBRA });
    drawText(ctx.page, block.emptyText ?? "No data for this period.", MARGIN, ctx.y - 17, ctx.regular, 9, MUTED, "center", CONTENT_W);
    ctx.y -= ROW_H * 1.6 + 14;
    return;
  }

  const drawRow = (cells: string[], font: PDFFont, shade: boolean) => {
    if (shade) {
      ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - ROW_H, width: CONTENT_W, height: ROW_H, color: ZEBRA });
    }
    block.columns.forEach((c, i) => {
      const w = widths[i] - CELL_PAD * 2;
      drawText(ctx.page, fit(cells[i] ?? "", font, 8.5, w), xs[i] + CELL_PAD, ctx.y - 11.8, font, 8.5, INK, c.align ?? "left", w);
    });
    ctx.y -= ROW_H;
  };

  block.rows.forEach((row, index) => {
    if (ensureSpace(ctx, ROW_H + (index === block.rows.length - 1 && block.footer ? ROW_H + 4 : 0))) {
      header();
    }
    drawRow(row, ctx.regular, index % 2 === 1);
    ctx.page.drawLine({
      start: { x: MARGIN, y: ctx.y },
      end: { x: PAGE_W - MARGIN, y: ctx.y },
      thickness: 0.4,
      color: LINE,
    });
  });

  if (block.footer) {
    if (ensureSpace(ctx, ROW_H + 4)) header();
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - ROW_H - 2, width: CONTENT_W, height: ROW_H + 2, color: SHADE });
    ctx.page.drawLine({
      start: { x: MARGIN, y: ctx.y },
      end: { x: PAGE_W - MARGIN, y: ctx.y },
      thickness: 1,
      color: INK,
    });
    ctx.y -= 1;
    drawRow(block.footer, ctx.bold, false);
    ctx.y -= 1;
  }
  ctx.y -= 16;
}

export async function generateReportPdf(
  doc: ReportDocument,
  logoPng: Uint8Array | null,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${doc.title}${doc.subtitle ? ` - ${doc.subtitle}` : ""} (${doc.rangeLabel})`);
  pdf.setAuthor(doc.sellerName);
  pdf.setCreator(doc.sellerName);

  const ctx: Ctx = {
    pdf,
    page: pdf.addPage([PAGE_W, PAGE_H]),
    y: PAGE_H - MARGIN,
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    doc,
    logo: logoPng ? await pdf.embedPng(logoPng).catch(() => null) : null,
  };

  drawFirstPageHeader(ctx);

  for (const block of doc.blocks) {
    if (block.type === "kpis") drawKpis(ctx, block.items);
    else if (block.type === "heading") drawHeading(ctx, block.text, block.note);
    else if (block.type === "note") drawNote(ctx, block.text);
    else drawTable(ctx, block);
  }

  const pages = pdf.getPages();
  pages.forEach((page, i) => {
    page.drawLine({
      start: { x: MARGIN, y: MARGIN + 12 },
      end: { x: PAGE_W - MARGIN, y: MARGIN + 12 },
      thickness: 0.5,
      color: LINE,
    });
    drawText(page, `${doc.sellerName} | ${doc.title} | Confidential`, MARGIN, MARGIN, ctx.regular, 7.5, MUTED);
    drawText(page, `Page ${i + 1} of ${pages.length}`, MARGIN, MARGIN, ctx.regular, 7.5, MUTED, "right", CONTENT_W);
  });

  return pdf.save();
}
