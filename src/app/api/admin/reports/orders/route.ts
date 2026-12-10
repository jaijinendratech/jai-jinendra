import { NextResponse, type NextRequest } from "next/server";
import { assertAdminApiAccess } from "@/lib/admin-api-auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getOrderReport, parseReportRange } from "@/lib/admin/reports";
import { buildOrderSummaryDocument } from "@/lib/admin/report-documents";
import { generateReportPdf } from "@/lib/reports/report-pdf";
import { pdfDownloadResponse, readReportLogo } from "@/lib/reports/pdf-response";

/** Order summary PDF for `?from=YYYY-MM-DD&to=YYYY-MM-DD` (India time, inclusive). */
export async function GET(request: NextRequest) {
  if (!(await assertAdminApiAccess())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Reports are unavailable." }, { status: 503 });
  }

  const sp = request.nextUrl.searchParams;
  const range = parseReportRange({ from: sp.get("from"), to: sp.get("to") });

  try {
    const { orders, summary } = await getOrderReport(range);
    const bytes = await generateReportPdf(
      buildOrderSummaryDocument(range, summary, orders),
      await readReportLogo(),
    );
    return pdfDownloadResponse(bytes, `Order-Summary_${range.from}_to_${range.to}.pdf`);
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "admin_report_error",
        report: "orders",
        error: err instanceof Error ? err.message : "unknown",
      }),
    );
    return NextResponse.json({ error: "Could not build the report." }, { status: 500 });
  }
}
