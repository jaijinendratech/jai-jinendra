import { readFile } from "node:fs/promises";
import path from "node:path";

let logoCache: Uint8Array | null | undefined;

/** Brand logo for PDF headers; null if the file is missing. */
export async function readReportLogo(): Promise<Uint8Array | null> {
  if (logoCache !== undefined) return logoCache;
  try {
    logoCache = new Uint8Array(
      await readFile(path.join(process.cwd(), "public", "brand", "logo-namkeens.png")),
    );
  } catch {
    logoCache = null;
  }
  return logoCache;
}

/** PDF download response. Never cached: reports contain customer data. */
export function pdfDownloadResponse(bytes: Uint8Array, fileName: string) {
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
