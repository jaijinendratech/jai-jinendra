import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertAdminApiAccess } from "@/lib/admin-api-auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getItemSalesReport, parseReportRange } from "@/lib/admin/reports";
import { buildItemSalesDocument, reportFileSlug } from "@/lib/admin/report-documents";
import { generateReportPdf } from "@/lib/reports/report-pdf";
import { pdfDownloadResponse, readReportLogo } from "@/lib/reports/pdf-response";

/**
 * Item-wise sales PDF for `?from&to` and `product=<product uuid>`;
 * `product=all` (or none) ranks every item.
 */
export async function GET(request: NextRequest) {
  if (!(await assertAdminApiAccess())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Reports are unavailable." }, { status: 503 });
  }

  const sp = request.nextUrl.searchParams;
  const range = parseReportRange({ from: sp.get("from"), to: sp.get("to") });
  const rawProduct = sp.get("product");
  const productId = rawProduct && rawProduct !== "all" ? rawProduct : null;
  if (productId && !z.string().uuid().safeParse(productId).success) {
    return NextResponse.json({ error: "Invalid item." }, { status: 400 });
  }

  try {
    const report = await getItemSalesReport(range, productId);
    if (!report) {
      return NextResponse.json({ error: "Item not found." }, { status: 404 });
    }
    const bytes = await generateReportPdf(buildItemSalesDocument(report), await readReportLogo());
    const slug = report.product ? reportFileSlug(report.product.name) || "item" : "all-items";
    return pdfDownloadResponse(bytes, `Item-Sales_${slug}_${range.from}_to_${range.to}.pdf`);
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "admin_report_error",
        report: "items",
        error: err instanceof Error ? err.message : "unknown",
      }),
    );
    return NextResponse.json({ error: "Could not build the report." }, { status: 500 });
  }
}
