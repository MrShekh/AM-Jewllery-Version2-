import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { requireServerActor } from "@/lib/auth";
import { handleApiError } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";
import {
  ALLOWED_VIDEO_MIMES,
  extForMime,
  MAX_VIDEO_BYTES,
} from "@/lib/app-attachments";

/**
 * Direct-to-Vercel-Blob client upload handler for Customer App videos (max 15 MB).
 * Bypasses Vercel's 4.5 MB Serverless Function payload cap cleanly.
 *
 * Also supports action: "REGISTER_VIDEO" to register the uploaded Blob URL
 * as an AppAttachment (kind: "VIDEO") tied to the authenticated user/customer.
 */
export async function POST(req: NextRequest) {
  try {
    const actor = await requireServerActor([
      "OWNER_ADMIN",
      "OPERATOR",
      "CUSTOMER",
      "CAD_DESIGNER",
    ]);

    const body = (await req.json()) as Record<string, unknown>;

    if (body?.action === "REGISTER_VIDEO") {
      const blobUrl = String(body.blobUrl || "").trim();
      const mimeType = String(body.mimeType || "video/mp4")
        .split(";")[0]
        .trim()
        .toLowerCase();
      const sizeBytes = Number(body.sizeBytes || 0);
      const originalName = path.basename(
        String(body.originalName || `video${extForMime(mimeType)}`)
      );

      if (
        !blobUrl.startsWith("https://") ||
        !blobUrl.includes(".blob.vercel-storage.com/")
      ) {
        return NextResponse.json(
          { ok: false, error: "Invalid Vercel Blob video URL" },
          { status: 400 }
        );
      }
      if (!ALLOWED_VIDEO_MIMES.has(mimeType)) {
        return NextResponse.json(
          { ok: false, error: "Only MP4, MOV, or WEBM videos are allowed" },
          { status: 400 }
        );
      }
      if (sizeBytes > MAX_VIDEO_BYTES) {
        return NextResponse.json(
          { ok: false, error: "Video must be under 15 MB" },
          { status: 400 }
        );
      }

      const created = await prisma.appAttachment.create({
        data: {
          organizationId: actor.organizationId,
          kind: "VIDEO",
          originalName,
          mimeType,
          sizeBytes: Math.max(0, Math.round(sizeBytes)),
          storageKey: blobUrl,
          scope: "PRIVATE",
          ownerUserId: actor.userId,
          customerId: actor.customerId ?? null,
        },
      });

      return NextResponse.json({
        ok: true,
        attachment: {
          id: created.id,
          kind: created.kind,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          originalName: created.originalName,
          url: `/api/app-attachments/${created.id}`,
        },
      });
    }

    // Standard @vercel/blob/client token exchange
    if (!process.env.BLOB_READ_WRITE_TOKEN?.trim()) {
      return NextResponse.json(
        { ok: false, error: "Vercel Blob storage is not configured" },
        { status: 503 }
      );
    }

    const jsonResponse = await handleUpload({
      body: body as unknown as HandleUploadBody,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith("am-jewellers-v2/app-media/videos/")) {
          throw new Error("Invalid video upload path");
        }
        return {
          allowedContentTypes: Array.from(ALLOWED_VIDEO_MIMES),
          maximumSizeInBytes: MAX_VIDEO_BYTES,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({
            organizationId: actor.organizationId,
            userId: actor.userId,
          }),
        };
      },
      onUploadCompleted: async () => {
        // Attachment row is registered synchronously by client via REGISTER_VIDEO
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (err) {
    return handleApiError(err);
  }
}
