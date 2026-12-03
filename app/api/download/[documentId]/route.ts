import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ConvexHttpClient } from "convex/browser";
import { NextResponse } from "next/server";

export async function GET(
  request: Request,
  { params }: { params: { documentId: string } },
) {
  const urlObj = new URL(request.url);
  const token = urlObj.searchParams.get("token");
  if (!token?.trim()) {
    return new NextResponse(null, { status: 401 });
  }

  const signedOnly = urlObj.searchParams.get("signedOnly") === "1";
  const certOnly = urlObj.searchParams.get("certificate") === "1";
  const previewOnly = urlObj.searchParams.get("preview") === "1";

  let variant: "combined" | "signed" | "certificate" | undefined;
  if (signedOnly) {
    variant = "signed";
  } else if (certOnly) {
    variant = "certificate";
  }

  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!convexUrl) {
    return new NextResponse(null, { status: 500 });
  }

  const client = new ConvexHttpClient(convexUrl);
  const documentId = params.documentId as Id<"documents">;

  const result = await client.query(api.documents.authorizeSignedPdfDownload, {
    documentId,
    token,
    ...(variant ? { variant } : {}),
  });

  if (!result?.url) {
    return new NextResponse(null, { status: 404 });
  }

  const pdfRes = await fetch(result.url);
  if (!pdfRes.ok) {
    return new NextResponse(null, { status: 502 });
  }

  const buf = await pdfRes.arrayBuffer();
  const safeFilename =
    result.filename.replace(/[^\x20-\x7E]/g, "_") || "document.pdf";

  if (!previewOnly) {
    /* Audit download — token validated inside Convex authorizeSignedPdfDownload */
    try {
      await client.mutation(api.documents.logCertificateDownloadPublic, {
        documentId,
        token,
        downloadKind:
          result.variant === "certificate"
            ? "certificate"
            : result.variant === "combined"
              ? "combined"
              : "signed",
      });
    } catch {
      /* non-fatal */
    }
  }

  return new NextResponse(buf, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${previewOnly ? "inline" : "attachment"}; filename="${safeFilename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
